import type { SessionPickerEntry } from "../tui-state.js";
import {
  createIndexedSessionPickerSearch,
  joinCapped,
  normaliseQuery,
  SEARCH_CACHE_MAX_SESSIONS,
  SEARCH_TEXT_MAX_CHARS,
  type IndexedSessionHit,
  type SessionPickerSearch,
  type SessionTextSource,
} from "./session-search.js";

/**
 * The picker's search index, built once per list and off the keystroke
 * (ATO-1659).
 *
 * Before, every query paid for the index on the TUI thread: the store's
 * `searchTranscripts` synced the FTS5 index first (the first sync reads
 * and writes up to 500 chats, and every later one still takes the write
 * lock and scans `sessions` for changed rows), and the loaded-list
 * matcher read a session's text the first time a query needed it.
 *
 * Now the first query on a list starts a build in the background, a few
 * sessions per tick (`setImmediate`, so keys and renders run between
 * ticks under a 16 ms budget): FTS5 sync one session at a time, then the text of each loaded
 * session. Queries reuse it: a keystroke is an FTS5 read and a scan of
 * text already in memory. A new list (the picker reopened, a chat made,
 * deleted, renamed or touched, another page loaded) is a new build,
 * which keeps the texts of the sessions whose `updatedAt` did not move
 * and syncs only the changed rows. While a build runs the search answers
 * prepared matches only when ready; an empty query can use already admitted
 * rows. {@link SessionPickerSearchIndex.building} drives the loading line.
 *
 * The answers are the ones {@link createIndexedSessionPickerSearch} gives
 * over the same index: the matching code is that function, fed from the
 * build.
 */

/** The store's FTS5 index, split so its sync can be spread over ticks. */
export interface PickerIndexSource {
  /** Live store/policy stamp: a write, deletion, visibility change or close invalidates all answers. */
  version?(): string | number;
  subscribe?(listener: (sessionId?: string, before?: string | number, after?: string | number) => void): () => void;
  /** Current transcript stamp for reuse across external revisions, without reading its text. */
  updatedAt?(sessionId: string): number | undefined;
  /** Refuse before caching titles, reading text or retaining an indexed hit. */
  isSearchable?(sessionId: string): boolean;
  /** Sync at most `budget` changed sessions; how many are left. Throws when there is no index. */
  sync(budget: number, sessionId?: string): number;
  /** Hits from what is indexed now, no sync. Throws when there is no index. */
  match(query: string, sessionId?: string): readonly IndexedSessionHit[];
}

/** Runs `task` later, after pending input and renders. */
export type PickerIndexScheduler = (task: () => void) => void;

/** Sessions synced per tick: the store's own per-transaction round. */
export const SYNC_SESSIONS_PER_TICK = 25;
/** Legacy rounds defining the total 500-session budget, not a limit on time-bounded ticks. */
export const SYNC_MAX_TICKS = 20;
/** Transcripts read from the store per tick. */
export const TEXT_READS_PER_TICK = 8;
/** Stop between individual sessions once this wall-clock budget is used. */
export const BUILD_TICK_BUDGET_MS = 16;

/** What the picker reads besides the search itself. */
export interface SessionSearchStatus {
  /** A query on `entries` would wait for a build: show the loading line. */
  building(entries: readonly SessionPickerEntry[], query: string): boolean;
  /** Called when a build finishes, so the view asks again. */
  subscribe(listener: () => void): () => void;
  /** Changes when a build finishes; for `useSyncExternalStore`. */
  version(): number;
}

export interface SessionPickerSearchIndex extends SessionSearchStatus {
  search: SessionPickerSearch;
  dispose(): void;
}

interface StoredText {
  updatedAt: number;
  raw: string;
  lower: string;
}

interface Build {
  entries: readonly SessionPickerEntry[];
  visible: SessionPickerEntry[];
  visibleIds: Set<string>;
  knownVisible: SessionPickerEntry[];
  revision: string | number | undefined;
  texts: Map<string, StoredText>;
  ready: boolean;
}

export function createSessionPickerSearchIndex(options: {
  index: PickerIndexSource;
  source?: SessionTextSource;
  schedule?: PickerIndexScheduler;
  now?: () => number;
}): SessionPickerSearchIndex {
  const { index, source } = options;
  const now = options.now ?? (() => performance.now());
  const schedule: PickerIndexScheduler =
    options.schedule ??
    ((task) => {
      setImmediate(task);
    });
  const listeners = new Set<() => void>();
  let current: Build | null = null;
  let previous = new Map<string, StoredText>();
  let builds = 0;
  /** FTS5 answers of the current build, per normalised query; `null` when it threw. */
  let hits = new Map<string, readonly IndexedSessionHit[] | null>();
  const dirtyQueries = new Map<string, Set<string>>();
  const changedSessions = new Set<string>();
  let refreshScheduled = false;
  // External revisions revalidate admission, but must not restart the same
  // list's bounded FTS backfill before any text can be prepared.
  let syncProgress: {entries: readonly SessionPickerEntry[]; used: number} | null = null;

  const eligible = (id: string): boolean => {
    try { return index.isSearchable?.(id) ?? true; } catch { return false; }
  };
  const makeMatcher = () => createIndexedSessionPickerSearch((needle) => {
    const changed = dirtyQueries.get(needle);
    if (hits.has(needle) && changed) {
      let kept = hits.get(needle) ?? [];
      for (const id of changed) {
        const replacement = index.match(needle, id).filter(hit => hit.sessionId === id && eligible(id));
        kept = [...kept.filter(hit => hit.sessionId !== id), ...replacement];
      }
      hits.set(needle, kept);
      dirtyQueries.delete(needle);
    }
    if (!hits.has(needle)) {
      try {
        hits.set(needle, index.match(needle).filter(hit => eligible(hit.sessionId)));
        // Queries are user input: bound the cache as well as transcript storage.
      } catch {
        hits.set(needle, null);
      }
      if (hits.size > 100) {
        const oldest = hits.keys().next().value!;
        hits.delete(oldest); dirtyQueries.delete(oldest);
      }
    }
    const answer = hits.get(needle);
    if (answer === null || answer === undefined) {
      // The loaded-list answer stands, as when the index cannot answer.
      throw new Error("session index unavailable");
    }
    return answer;
  }, undefined, source ? entry => current?.texts.get(entry.sessionId) : undefined);
  let matcher = makeMatcher();

  const start = (entries: readonly SessionPickerEntry[]): void => {
    const revision = index.version?.();
    if (current?.entries === entries && current.revision === revision) return;
    const knownIds = new Set(current && current.revision === revision ? current.visible.map(entry => entry.sessionId) : []);
    const knownVisible = entries.filter(entry => knownIds.has(entry.sessionId));
    // Retained text is quarantined until this build rechecks admission and its live stamp.
    const retained = new Map([...previous, ...(current?.texts ?? [])]);
    previous = new Map(entries.filter(entry => retained.has(entry.sessionId))
      .slice(0, SEARCH_CACHE_MAX_SESSIONS).map(entry => [entry.sessionId, retained.get(entry.sessionId)!]));
    const build: Build = { entries, visible: [], visibleIds: new Set(), knownVisible, revision, texts: new Map(), ready: false };
    current = build;
    hits = new Map();
    dirtyQueries.clear();
    matcher = makeMatcher();
    const pending: SessionPickerEntry[] = [];
    let checked = 0;
    if (syncProgress?.entries !== entries) syncProgress = {entries, used: 0};
    const progress = syncProgress;
    let syncDone = false;
    let next = 0;

    const tick = (): void => {
      if (current !== build) return; // A newer list took over.
      if (index.version?.() !== build.revision) {
        start(entries);
        return;
      }
      const deadline = now() + BUILD_TICK_BUDGET_MS;
      // Eligibility checks can read SQLite too. Batch those before retaining
      // any private title or requesting its transcript.
      if (checked < entries.length) {
        const end = entries.length;
        for (; checked < end && now() < deadline; checked += 1) {
          const entry = entries[checked]!;
          if (!eligible(entry.sessionId)) { previous.delete(entry.sessionId); continue; }
          if (!build.visibleIds.has(entry.sessionId)) {
            build.visibleIds.add(entry.sessionId); build.visible.push(entry);
          }
          if (source && pending.length < SEARCH_CACHE_MAX_SESSIONS) pending.push(entry);
        }
        schedule(tick);
        return;
      }
      if (!syncDone) {
        try {
          let processed = 0;
          while (!syncDone && processed < SYNC_SESSIONS_PER_TICK && now() < deadline) {
            const left = index.sync(1);
            progress.used += 1; processed += 1;
            syncDone = left === 0 || progress.used >= SYNC_MAX_TICKS * SYNC_SESSIONS_PER_TICK;
          }
        } catch {
          // No index, a busy lock or a closed store: search what is indexed.
          syncDone = true;
        }
        schedule(tick);
        return;
      }
      let reads = 0;
      while (next < pending.length && reads < TEXT_READS_PER_TICK && now() < deadline) {
        const entry = pending[next++];
        if (entry === undefined) break;
        if (!eligible(entry.sessionId)) continue;
        const kept = previous.get(entry.sessionId);
        const updatedAt = index.updatedAt?.(entry.sessionId) ?? entry.updatedAt;
        if (kept && kept.updatedAt === updatedAt) {
          build.texts.set(entry.sessionId, kept);
          continue;
        }
        reads += 1;
        let raw = "";
        try {
          raw = joinCapped(source?.(entry.sessionId) ?? [], SEARCH_TEXT_MAX_CHARS);
        } catch {
          // A store that cannot answer leaves the title to match on.
        }
        build.texts.set(entry.sessionId, { updatedAt, raw, lower: raw.toLowerCase() });
      }
      if (next < pending.length) {
        schedule(tick);
        return;
      }
      previous.clear();
      build.ready = true;
      builds += 1;
      for (const listener of [...listeners]) listener();
    };
    schedule(tick);
  };

  const invalidate = (retainTexts = false): void => {
    if (!retainTexts) syncProgress = null;
    previous = retainTexts ? new Map([...previous, ...(current?.texts ?? [])]) : new Map();
    current?.texts.clear();
    if (current) { current.visible.length = 0; current.visibleIds.clear(); }
    if (current) current.knownVisible.length = 0;
    current = null;
    hits.clear();
    dirtyQueries.clear();
    changedSessions.clear();
    matcher = makeMatcher();
    builds += 1;
    // Store writes may be inside a transaction. Render only after it settles.
    queueMicrotask(() => { for (const listener of [...listeners]) listener(); });
  };
  const changed = (sessionId?: string, before?: string | number, after?: string | number): void => {
    if (sessionId === undefined) { invalidate(); return; }
    const build = current;
    if (!build) return;
    if (before !== undefined && before !== build.revision) { invalidate(true); return; }
    // A known local write acknowledges its version without abandoning the build.
    build.revision = after ?? index.version?.();
    if (index.version?.() !== build.revision) { invalidate(); return; }
    previous.delete(sessionId);
    build.texts.delete(sessionId);
    if (!eligible(sessionId)) {
      build.visibleIds.delete(sessionId);
      build.visible = build.visible.filter(entry => entry.sessionId !== sessionId);
      build.knownVisible = build.knownVisible.filter(entry => entry.sessionId !== sessionId);
    }
    for (const [needle, rows] of hits) {
      hits.set(needle, rows?.filter(hit => hit.sessionId !== sessionId) ?? null);
      const ids = dirtyQueries.get(needle) ?? new Set<string>();
      ids.add(sessionId);
      dirtyQueries.set(needle, ids);
      if (ids.size > SYNC_SESSIONS_PER_TICK) { hits.delete(needle); dirtyQueries.delete(needle); }
    }
    matcher = makeMatcher();
    builds += 1;
    queueMicrotask(() => { for (const listener of [...listeners]) listener(); });
    changedSessions.add(sessionId);
    if (refreshScheduled) return;
    refreshScheduled = true;
    const refresh = (): void => {
      refreshScheduled = false;
      if (current !== build) return;
      if (index.version?.() !== build.revision) { invalidate(); return; }
      const id = changedSessions.values().next().value;
      if (id === undefined) return;
      changedSessions.delete(id);
      try { index.sync(1, id); } catch { /* Keep the eligible loaded-list fallback. */ }
      // A query may have run while this session was still absent from FTS.
      for (const needle of hits.keys()) {
        const ids = dirtyQueries.get(needle) ?? new Set<string>();
        ids.add(id); dirtyQueries.set(needle, ids);
      }
      const entry = build.entries.find(row => row.sessionId === id);
      if (entry && eligible(id)) {
        if (!build.visibleIds.has(id)) { build.visibleIds.add(id); build.visible.push(entry); }
        if (source && build.visible.findIndex(row => row.sessionId === id) < SEARCH_CACHE_MAX_SESSIONS) {
          let raw = "";
          try { raw = joinCapped(source(id), SEARCH_TEXT_MAX_CHARS); } catch { /* Title remains available. */ }
          build.texts.set(id, { updatedAt: index.updatedAt?.(id) ?? entry.updatedAt, raw, lower: raw.toLowerCase() });
        }
      }
      matcher = makeMatcher();
      builds += 1;
      for (const listener of [...listeners]) listener();
      if (changedSessions.size > 0) { refreshScheduled = true; schedule(refresh); }
    };
    schedule(refresh);
  };
  const unsubscribe = index.subscribe?.(changed);

  const building = (entries: readonly SessionPickerEntry[], query: string): boolean => {
    if (normaliseQuery(query).length === 0 && !index.isSearchable) return false;
    return !(current?.entries === entries && current.ready && current.revision === index.version?.());
  };

  return {
    search: (entries, query) => {
      if (normaliseQuery(query).length === 0 && !index.isSearchable) return entries;
      start(entries);
      if (!current?.ready) return normaliseQuery(query).length === 0 && current
        ? current.knownVisible.length > 0 ? current.knownVisible : current.visible
        : [];
      if (normaliseQuery(query).length === 0) return current.visible;
      const build = current;
      const epoch = builds;
      const result = matcher(build.visible, query);
      if (current !== build || builds !== epoch || index.version?.() !== build.revision) {
        if (current === build && index.version?.() !== build.revision) invalidate();
        return [];
      }
      return result;
    },
    building,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => builds,
    dispose: () => { unsubscribe?.(); invalidate(); listeners.clear(); },
  };
}

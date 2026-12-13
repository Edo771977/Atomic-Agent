import {
  collectExpiredReplies, editStoredReplies, listStoredReplies, openReplyRetention, writeWithReplyRetention,
  type ReplyEdit, type ReplyEditResult, type ReplyListing,
} from "./reply-version-store.js";
import type Database from "better-sqlite3";
import { Database as DatabaseCtor } from "../native/load-better-sqlite3.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { getConfig } from "../config/index.js";
import {
  stripEphemeral,
  sessionBirthId,
  type SessionState,
  type SessionStatus,
} from "./session-state.js";
import { normalizeSessionState } from "./normalize-session-state.js";
import { READ_TAINT_METADATA_KEY, withReadTaintFrom } from "./stored-read-taint.js";
import {
  SESSION_ARCHIVED_METADATA_KEY,
  SESSION_ARCHIVED_SET_AT_KEY,
  readSessionArchivedSetAt,
  withArchivedMetadata,
  withSessionArchived,
} from "./session-archived.js";
import {
  SESSION_TRASHED_METADATA_KEY,
  SESSION_TRASHED_SET_AT_KEY,
  readSessionTrashedSetAt,
  withSessionTrashed,
  withStoredTrashed,
  type StoredTrashed,
} from "./session-trashed.js";
import {
  TRASHED_LIST_MAX,
  TRASHED_LIST_SQL,
  toTrashedSummary,
  type TrashedRow,
  type TrashedListOptions,
  type TrashedSessionSummary,
} from "./session-trash-list.js";
import { LIVE_SESSION_STATUSES } from "./session-retention.js";
import type { SessionSummary } from "./session-summary.js";
import {
  summaryPageParams,
  SUMMARY_FIRST_PAGE_SQL,
  SUMMARY_NEXT_PAGE_SQL,
  toSummary,
  type SessionSummaryPageOptions,
  type SummaryRow,
} from "./session-summary-page.js";
import {
  SESSION_TITLE_METADATA_KEY,
  SESSION_TITLE_USER_SET_AT_KEY,
  readSessionTitle,
} from "./session-title.js";
import {
  readUserTitleSetAt,
  withUserSessionTitle,
} from "./session-title-user.js";
import {
  currentTurnOwnerProbe,
  databaseIdentity,
  isTurnOwnerGone,
  serializeTurnOwner,
  turnOwnerFor,
  type TurnOwnerProbe,
} from "./turn-owner.js";
import {
  ensureTurnProgressColumn,
  parseTurnProgress,
  prepareTurnProgressStatements,
  serializeTurnProgress,
  type TurnProgress,
  type TurnProgressStatements,
} from "./turn-progress.js";
import {
  ARCHIVED_TURNS_KEY,
  TURN_ARCHIVE_TABLE,
  archivedTurnsMarker,
  carriesArchivedTurnsMarker,
  ensureTurnArchiveTable,
  prepareTurnArchiveStatements,
  restoreArchivedTurns,
  syncTurnArchive,
  turnArchiveTableExists,
  type TurnArchiveStatements,
} from "./turn-archive.js";
import {
  SessionSearchIndex,
  classifySessionForSearch,
  forgetSessionSearchRows,
  searchableSessionSource,
  type SessionSearchHit,
  type SessionSearchOptions,
  type SessionSearchResult,
} from "./session-search.js";
import {
  isIncognitoSession,
  newIncognitoMark,
  orphanIncognitoSessionIds,
  storedSessionIsIncognito,
  storedIncognitoOwnerGone,
  type IncognitoMark,
} from "./incognito.js";

// `turn_owner` names the process running a turn on the row (see
// `beginTurn`) and is null otherwise — a shutdown's stand-in keeps it
// until the turn's own end or the store's last release (see
// `releaseOwnTurns`). Databases made before it existed get it from
// `ensureTurnOwnerColumn`; a binary that predates it never names the
// column, so it reads and writes such a file exactly as before.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  working_dir  TEXT NOT NULL,
  status       TEXT NOT NULL,
  payload      TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  turn_owner   TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_working_dir ON sessions(working_dir);
CREATE INDEX IF NOT EXISTS idx_sessions_updated_id ON sessions(updated_at DESC, id DESC);
`;

const COUNT_UNREADABLE_SQL = `SELECT COUNT(*) AS n FROM sessions WHERE NOT json_valid(payload)`;

/**
 * The user messages and closing replies of one session, in transcript
 * order, lifted out of the JSON in SQL with the summary page's guards
 * (see `session-summary-page.ts`). The `CASE` hands `json_each` an empty
 * document for a payload it cannot walk — a guard in `WHERE` would not
 * do, since `json_each` sits in the join, not in a subquery the `WHERE`
 * can short-circuit — and `t.type = 'object'` keeps `json_extract` off
 * elements that are not objects. Tool calls, tool results and progress
 * notes are left out; a JSON `true` reads back as `1`.
 */
const CHAT_LINES_SQL = `
SELECT json_extract(t.value, '$.kind') AS kind,
       json_extract(t.value, '$.text') AS text
  FROM sessions AS s,
       json_each(CASE WHEN json_valid(s.payload)
                       AND json_type(s.payload, '$.turns') = 'array'
                      THEN s.payload ELSE '{}' END,
                 '$.turns') AS t
 WHERE s.id = @id
   AND t.type = 'object'
   AND json_extract(t.value, '$.kind') IN ('user', 'assistant_reply')
   AND json_type(t.value, '$.text') = 'text'
   AND json_extract(t.value, '$.progressNote') IS NOT 1
 ORDER BY t.key ASC`;

/**
 * {@link CHAT_LINES_SQL} with the turns kept in the archive
 * (`turn-archive.ts`) read first: only the rows the payload's marker
 * counts, then the payload's own `turns`. Each arm keeps its guards in
 * its own `WHERE`, in the order the single-table query has them. An
 * archived row is always one whole JSON document, so `json_extract` on
 * it cannot raise; the `CASE` is there for a row written by hand.
 */
const CHAT_LINES_WITH_ARCHIVE_SQL = `
SELECT kind, text FROM (
  SELECT 0 AS part, a.idx AS ord,
         json_extract(CASE WHEN json_valid(a.turn) THEN a.turn ELSE '{}' END, '$.kind') AS kind,
         json_extract(CASE WHEN json_valid(a.turn) THEN a.turn ELSE '{}' END, '$.text') AS text
    FROM sessions AS s
    JOIN ${TURN_ARCHIVE_TABLE} AS a ON a.session_id = s.id
   WHERE s.id = @id
     AND json_valid(s.payload)
     AND a.idx < COALESCE(json_extract(s.payload, '$.${ARCHIVED_TURNS_KEY}.count'), 0)
     AND json_valid(a.turn)
     AND json_type(a.turn) = 'object'
     AND json_extract(a.turn, '$.kind') IN ('user', 'assistant_reply')
     AND json_type(a.turn, '$.text') = 'text'
     AND json_extract(a.turn, '$.progressNote') IS NOT 1
  UNION ALL
  SELECT 1 AS part, t.key AS ord,
         json_extract(t.value, '$.kind') AS kind,
         json_extract(t.value, '$.text') AS text
    FROM sessions AS s,
         json_each(CASE WHEN json_valid(s.payload)
                         AND json_type(s.payload, '$.turns') = 'array'
                        THEN s.payload ELSE '{}' END,
                   '$.turns') AS t
   WHERE s.id = @id
     AND t.type = 'object'
     AND json_extract(t.value, '$.kind') IN ('user', 'assistant_reply')
     AND json_type(t.value, '$.text') = 'text'
     AND json_extract(t.value, '$.progressNote') IS NOT 1
)
 ORDER BY part ASC, ord ASC`;

/** One line of `listChatLines`. */
export interface SessionChatLine {
  kind: "user" | "assistant_reply";
  text: string;
}

const LIVE_STATUS_SQL_LIST = LIVE_SESSION_STATUSES.map(
  (status) => `'${status}'`,
).join(", ");

const LIVE_STATUSES: ReadonlySet<string> = new Set(LIVE_SESSION_STATUSES);

/**
 * A status-only write. The column is where a row's status lives — every
 * reader takes it from there (`readPayload`) — so this moves the column
 * and touches the payload only to set `lastError`, keeping the payload's
 * own `status` in step while it is there. A payload that is not JSON is
 * left as it is: no reader can parse it anyway.
 */
const END_TURN_SQL = `status = @status,
       payload = CASE WHEN @set_last_error = 0 OR NOT json_valid(payload)
                      THEN payload
                      ELSE json_set(payload, '$.status', @status, '$.lastError', @last_error)
                 END`;

/**
 * How a turn that could not write its own end is recorded instead: the
 * status it ends on, and what becomes of `lastError` — a sentence to
 * set, `null` to clear it, absent to keep what the row has.
 */
export interface TurnEnding {
  readonly status: SessionStatus;
  readonly lastError?: string | null;
}

function endingParams(ending: TurnEnding): {
  status: SessionStatus;
  set_last_error: number;
  last_error: string | null;
} {
  return {
    status: ending.status,
    set_last_error: ending.lastError === undefined ? 0 : 1,
    last_error: ending.lastError ?? null,
  };
}

export const SESSION_TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const TOMBSTONE_SCHEMA = `CREATE TABLE IF NOT EXISTS session_tombstones (
  id TEXT NOT NULL, birth_id TEXT NOT NULL DEFAULT 'legacy', deleted_at INTEGER NOT NULL,
  PRIMARY KEY (id, birth_id))`;
const STORED_BIRTH = `CASE WHEN json_valid(payload) THEN
  CASE WHEN json_type(payload, '$.birthId') = 'text' THEN COALESCE(NULLIF(json_extract(payload, '$.birthId'), ''), 'legacy')
  ELSE 'legacy' END ELSE 'legacy' END`;

interface SessionTombstoneStatements {
  remember: Database.Statement;
  exists: Database.Statement;
  currentBirth: Database.Statement;
  prune: Database.Statement;
}

/** What a write needs to know about the row it is about to replace. ATO-2332: and its Trash flag. */
interface StoredRow extends StoredTrashed {
  /** The generated title, `null` when there is none. */
  title: string | null;
  /** When the operator set that title, `null` for a generated one. */
  titleSetByUserAt: number | null;
  status: string;
  turnOwner: string | null;
  /** How many leading turns the row keeps in the archive; 0 for none. */
  archivedCount: number;
  /** ATO-1150: whether the operator archived the chat (`session-archived.ts`). */
  chatArchived: boolean;
  /** When the operator last archived or unarchived it, `null` when never. */
  chatArchivedSetAt: number | null;
  /** The stored read taint stamp (`stored-read-taint.ts`), `undefined` when none. */
  readTaint: unknown;
}

/**
 * Whether writing `state` over `stored` would lose archived history
 * (ATO-1271), in which case the write is skipped:
 *
 * - the archive is unavailable and `state` is a whole transcript, while
 *   the row keeps its prefix in the archive: stored in full, the tail
 *   would stand for the whole history and the next write that can see
 *   the archive would find it unrelated and drop it;
 * - `state` is only a tail (loaded without the archive, so it still
 *   carries the marker) and the row no longer counts any archived turns:
 *   another write stored the transcript in full since, and writing the
 *   tail over it would leave nothing in front of it.
 */
function dropsArchivedHistory(
  state: SessionState,
  stored: StoredRow | undefined,
  archive: TurnArchiveStatements | null,
): boolean {
  const storedCount = stored?.archivedCount ?? 0;
  if (carriesArchivedTurnsMarker(state)) return storedCount === 0;
  return archive === null && storedCount > 0;
}

/**
 * The status a plain `save` may write over `stored`.
 *
 * A row's live status belongs to the turn that set it. While a row
 * carries a turn's mark the stored status stands, whatever the copy
 * being saved says — a model stamp from a copy read before the turn
 * would otherwise say the session is idle while it runs. And `save`
 * never writes a live status of its own: a copy read while a turn was
 * running would put `running` back after that turn had ended, with no
 * mark left that anything would ever take off. It keeps what the row
 * says instead, or `pending` where that is itself a live status nothing
 * owns.
 */
function statusForSave(
  incoming: SessionStatus,
  stored: StoredRow | undefined,
): SessionStatus {
  if (stored !== undefined && stored.turnOwner !== null) {
    return stored.status as SessionStatus;
  }
  if (!LIVE_STATUSES.has(incoming)) return incoming;
  if (stored === undefined || LIVE_STATUSES.has(stored.status)) {
    return "pending";
  }
  return stored.status as SessionStatus;
}

/**
 * A turn whose process stopped before the turn could write its end: the
 * app quit or was killed mid-turn, or the process died. `cancelled`, the
 * same status a stopped turn gets, because nothing failed — the turn was
 * cut off — and the sentence says by what.
 */
export const INTERRUPTED_TURN_ENDING: TurnEnding = {
  status: "cancelled",
  lastError: "turn interrupted: the agent stopped before it finished",
};

export interface SessionStoreOptions {
  dbFile?: string;
  /**
   * This process, as the turn marks it writes and the boot sweep see it.
   * Tests pin it; production reads it off the process and the host.
   */
  turnOwnerProbe?: TurnOwnerProbe;
  /**
   * How long a statement waits on another connection's lock before it
   * fails (better-sqlite3's `timeout`, 5 s by default). Tests shorten it.
   */
  busyTimeoutMs?: number;
  /**
   * Tests only: behave as if the archive table could not be created or
   * read (a read-only file, a write lock held past the busy timeout), and
   * never retry. See `turn-archive.ts`.
   */
  turnArchiveUnavailable?: boolean;
  /**
   * Issue #109: read a session's fusion project from its folder store on
   * `load` (and migrate an embedded one there). Absent: a project stays
   * embedded in the session JSON, as before.
   */
  projectStore?: import("./session-project-store.js").SessionProjectStore;
}

/** How long after a failed attempt the store tries the archive table again. */
const ARCHIVE_RETRY_MS = 30_000;

/** The statements that read and write turn marks (`beginTurn` and on). */
interface TurnMarkStatements {
  begin: Database.Statement;
  release: Database.Statement;
  standIn: Database.Statement;
  listLive: Database.Statement;
  recover: Database.Statement;
}

/** A write that would replace archived history with a tail; see `write`. */
function warnArchivedWriteSkipped(id: string): void {
  process.emitWarning(
    `session ${id}: not saved, its compacted turns are archived and the archive table is unavailable`,
    { code: "ATOMIC_SESSION_ARCHIVE_UNAVAILABLE" },
  );
}

/** A row as the readers select it: the id and status columns and the payload. */
interface StoredPayloadRow {
  id?: unknown;
  status?: unknown;
  payload: string;
}

/** Thrown inside a write transaction to roll it back; never escapes. */
const ROLLBACK = Symbol("rollback");

/** Narrow projection returned by `listRecentWorkingDirs`. */
export interface RecentWorkingDirRow {
  workingDir: string;
  updatedAt: number;
}

/** `metadata.archived` is a literal `true`, as `readSessionArchived` reads it. */
const IS_ARCHIVED_SQL = `
SELECT 1 AS hit
  FROM sessions
 WHERE id = ?
   AND json_valid(payload)
   AND json_type(payload, '$.metadata.archived') = 'true'`;

/** A Trash mutation found a live owner after acquiring the database write lock. */
export class SessionTurnInProgressError extends Error {
  constructor() { super("this chat has a turn in progress"); this.name = "SessionTurnInProgressError"; }
}

/**
 * Durable session persistence. The SessionState is serialised as JSON,
 * optimising for developer iteration over schema stability, except for the
 * turns a context compaction covers: those move to `session_turn_archive`
 * once, so a long session's every write does not re-serialise its whole
 * history (`turn-archive.ts`, ATO-1271).
 */
export class SessionStore {
  private readonly db: Database.Database;
  private readonly insertStmt: Database.Statement;
  private readonly insertIfAbsentStmt: Database.Statement;
  private readonly updateStmt: Database.Statement;
  private readonly selectStmt: Database.Statement;
  private readonly trashVisibilityStmt: Database.Statement;
  private readonly selectStoredStmt: Database.Statement;
  private readonly selectStoredBareStmt: Database.Statement;
  private readonly listByWorkingDirStmt: Database.Statement;
  private readonly listRecentStmt: Database.Statement;
  private readonly listRecentDirsStmt: Database.Statement;
  private readonly summaryFirstPageStmt: Database.Statement;
  private readonly summaryNextPageStmt: Database.Statement;
  private readonly countUnreadableStmt: Database.Statement;
  /** ATO-2474: `listTrashed`'s read, prepared on first use. */
  private trashedListStmt: Database.Statement | null = null;
  private readonly chatLinesStmt: Database.Statement;
  private readonly deleteStmt: Database.Statement;
  private readonly discardedIncognito = new Map<string, Set<string>>();
  private tombstoneStatements: SessionTombstoneStatements | null = null;
  private readonly finishTurnStmt: Database.Statement;
  /**
   * `null` while this database has no `turn_owner` column — the open that
   * should have added it could not (`turnMarksUnavailable`). Every turn
   * mark method is then a no-op, and the store works as it did before
   * marks existed.
   */
  private readonly marks: TurnMarkStatements | null;
  private readonly marksUnavailable: string | null;
  /**
   * Turn progress markers (`turn-progress.ts`): `null` while this
   * database has no `turn_progress` column, or no turn marks to guard
   * them with. Checkpoints are then skipped and the store works as it
   * did before them.
   */
  private readonly progress: TurnProgressStatements | null;
  /**
   * The archive of compacted turns (`turn-archive.ts`, ATO-1271), or
   * `null` while the table could not be created or read. Retried lazily
   * (`turnArchive`), never given up on for the store's lifetime: a lock
   * held at open must not leave this process unable to read archived
   * history that another process wrote.
   */
  private archiveStatements: TurnArchiveStatements | null = null;
  private archiveChatLinesStmt: Database.Statement | null = null;
  private archiveRetryAt = 0;
  private readonly archiveForcedOff: boolean;
  /** The database file's real path, as marks record it; `undefined` in memory. */
  private readonly dbIdentity: string | undefined;
  /**
   * How many rows `load` / `listRecent` / `listByWorkingDir` have skipped
   * because their payload would not parse. Counts every skip, so the
   * same bad row read twice counts twice; `countUnreadable` is the
   * number of such rows in the table.
   */
  private unreadableSkips = 0;
  private readonly turnOwnerProbe: TurnOwnerProbe;
  private readonly projectStore: import("./session-project-store.js").SessionProjectStore | undefined;
  /**
   * The rows this store has marked `running` and not yet ended, with the
   * exact mark it wrote on each — so a release only ever clears its own
   * mark, never one another process put there since.
   */
  private readonly ownTurns = new Map<string, string>();
  /**
   * ATO-586: incognito chats this store has written and not yet deleted.
   * While any is open the connection runs with `secure_delete` on, so the
   * pages each save frees are zeroed rather than left holding the chat's
   * text; off otherwise, since zeroing costs every save of an ordinary
   * chat about half again its write time.
   */
  private readonly openIncognito = new Set<string>();
  private readonly issuedIncognitoMarks = new WeakSet<IncognitoMark>();
  private readonly ownedIncognitoMarks = new Map<string, string>();
  private secureDelete = false;
  /** Built on the first search (ATO-1149); see `session-search.ts`. */
  private searchIndex: SessionSearchIndex | null = null;
  private searchIndexNeedsReset = false;
  private searchGeneration = 0;
  private searchClosed = false;
  private readonly searchListeners = new Set<(sessionId?: string, before?: string, after?: string) => void>();

  constructor(options: SessionStoreOptions = {}) {
    const config = getConfig();
    const file = options.dbFile ?? config.paths.sessionsDbFile;
    mkdirSync(dirname(file), { recursive: true });
    this.db =
      options.busyTimeoutMs === undefined
        ? new DatabaseCtor(file)
        : new DatabaseCtor(file, { timeout: options.busyTimeoutMs });
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
    openReplyRetention(this.db);
    this.marksUnavailable = ensureTurnOwnerColumn(this.db);
    const withMarks = this.marksUnavailable === null;
    // Checkpoints are guarded on the turn's mark, so they need both.
    const withProgress =
      withMarks && ensureTurnProgressColumn(this.db) === null;
    this.archiveForcedOff = options.turnArchiveUnavailable === true;
    this.turnArchive();
    this.turnOwnerProbe = options.turnOwnerProbe ?? currentTurnOwnerProbe();
    this.projectStore = options.projectStore;
    this.dbIdentity = databaseIdentity(file);
    // A locked legacy database must still open for reads. Retry before any write;
    // if tombstones cannot be checked, fail that write rather than resurrect data.
    try { this.sessionTombstones().prune.run(Date.now() - SESSION_TOMBSTONE_TTL_MS); } catch { /* Deferred until the next write. */ }
    this.insertStmt = this.db.prepare(
      `INSERT INTO sessions (id, working_dir, status, payload, created_at, updated_at)
       VALUES (@id, @working_dir, @status, @payload, @created_at, @updated_at)`,
    );
    // Names no `turn_owner`: a copied row never carries a turn mark.
    this.insertIfAbsentStmt = this.db.prepare(
      `INSERT OR IGNORE INTO sessions (id, working_dir, status, payload, created_at, updated_at)
       VALUES (@id, @working_dir, @status, @payload, @created_at, @updated_at)`,
    );
    this.updateStmt = this.db.prepare(
      `UPDATE sessions
       SET working_dir = @working_dir,
           status = @status,
           payload = @payload,
           updated_at = @updated_at
       WHERE id = @id`,
    );
    // Every reader takes `status` from the column, beside the payload:
    // see `readPayload`.
    this.trashVisibilityStmt = this.db.prepare(`SELECT id,
      json_type(payload, '$.incognito') AS incognitoType,
      json_extract(payload, '$.metadata') AS metadata
      FROM sessions WHERE id = ? AND json_valid(payload)`);
    this.selectStmt = this.db.prepare(
      `SELECT id, status, payload FROM sessions WHERE id = ?`,
    );
    // Projected in SQL rather than parsed in JS: `save` runs this on
    // every write, and a transcript payload is the one thing in this
    // row worth not re-parsing.
    const turnOwnerColumn = withMarks ? "turn_owner" : "NULL";
    this.selectStoredStmt = this.db.prepare(
      `SELECT status, ${turnOwnerColumn} AS turnOwner,
              json_extract(payload, '$.metadata.${SESSION_TITLE_METADATA_KEY}') AS title,
              json_extract(payload, '$.metadata.${SESSION_TITLE_USER_SET_AT_KEY}') AS titleSetByUserAt,
              json_extract(payload, '$.${ARCHIVED_TURNS_KEY}.count') AS archivedCount,
              json_extract(payload, '$.metadata.${SESSION_ARCHIVED_METADATA_KEY}') AS chatArchived,
              json_extract(payload, '$.metadata.${SESSION_ARCHIVED_SET_AT_KEY}') AS chatArchivedSetAt,
              json_extract(payload, '$.metadata.${SESSION_TRASHED_METADATA_KEY}') AS chatTrashed,
              json_extract(payload, '$.metadata.${SESSION_TRASHED_SET_AT_KEY}') AS chatTrashedSetAt,
              payload -> '$.metadata.${READ_TAINT_METADATA_KEY}' AS readTaint
       FROM sessions WHERE id = ?`,
    );
    this.selectStoredBareStmt = this.db.prepare(
      `SELECT status, ${turnOwnerColumn} AS turnOwner FROM sessions WHERE id = ?`,
    );
    this.listByWorkingDirStmt = this.db.prepare(
      `SELECT id, status, payload FROM sessions WHERE working_dir = ? ORDER BY updated_at DESC LIMIT ?`,
    );
    this.listRecentStmt = this.db.prepare(
      `SELECT id, status, payload FROM sessions ORDER BY updated_at DESC LIMIT ?`,
    );
    // ATO-586: an incognito chat's folder is not a recent one. `instr`
    // first, so only a payload that names the key is parsed as JSON.
    this.listRecentDirsStmt = this.db.prepare(
      `SELECT working_dir AS workingDir, updated_at AS updatedAt
       FROM sessions
       WHERE NOT (instr(payload, '"incognito"') > 0
                  AND json_valid(payload)
                  AND json_type(payload, '$.incognito') = 'object')
       ORDER BY updated_at DESC LIMIT ?`,
    );
    // Two statements, one SQL text: the cursor has to be absent from
    // the first page's `WHERE` for SQLite to plan a plain index walk,
    // and present in the rest for it to plan a range seek. A single
    // statement with a nullable cursor gets neither.
    this.summaryFirstPageStmt = this.db.prepare(SUMMARY_FIRST_PAGE_SQL);
    this.summaryNextPageStmt = this.db.prepare(SUMMARY_NEXT_PAGE_SQL);
    this.countUnreadableStmt = this.db.prepare(COUNT_UNREADABLE_SQL);
    this.chatLinesStmt = this.db.prepare(CHAT_LINES_SQL);
    this.deleteStmt = this.db.prepare(`DELETE FROM sessions WHERE id = ?`);
    this.finishTurnStmt = withMarks
      ? this.db.prepare(
          `UPDATE sessions
           SET working_dir = @working_dir,
               status = @status,
               payload = @payload,
               updated_at = @updated_at,
               turn_owner = NULL
           WHERE id = @id`,
        )
      : this.updateStmt;
    this.marks = withMarks ? this.prepareMarkStatements() : null;
    this.progress = withProgress
      ? prepareTurnProgressStatements(this.db)
      : null;
  }

  /**
   * Why this store runs without turn marks, or `null` when it has them:
   * the open that should have added the `turn_owner` column to an older
   * database could not (another process held the write lock past the
   * busy timeout, a file this process may only read). Sessions are
   * stored as before, no turn is marked, and the next open tries the
   * column again. Bootstrap logs it.
   */
  get turnMarksUnavailable(): string | null {
    return this.marksUnavailable;
  }

  private prepareMarkStatements(): TurnMarkStatements {
    return {
      // Two columns and nothing else, at every turn start: the payload is
      // not rewritten (readers take the status from the column), and
      // `updated_at` is left alone — the row's content has not changed,
      // and it is what every list orders by and the desktop reads
      // "unread" from.
      begin: this.db.prepare(
        `UPDATE sessions SET status = 'running', turn_owner = @owner WHERE id = @id`,
      ),
      release: this.db.prepare(
        `UPDATE sessions
         SET ${END_TURN_SQL},
             turn_owner = NULL
         WHERE id = @id AND turn_owner IS @owner`,
      ),
      // The same, keeping the mark: a stand-in the turn's own end can
      // still replace (`releaseOwnTurns` with `keepMarks`).
      standIn: this.db.prepare(
        `UPDATE sessions
         SET ${END_TURN_SQL}
         WHERE id = @id AND turn_owner IS @owner`,
      ),
      // By status, not by mark: `idx_sessions_status` keeps this to the
      // few rows that claim a live turn, and reading `turn_owner` — stored
      // after the payload — on every row would read every transcript.
      listLive: this.db.prepare(
        `SELECT id, status, turn_owner AS turnOwner
         FROM sessions WHERE status IN (${LIVE_STATUS_SQL_LIST})`,
      ),
      // Guarded on what the sweep read, so a turn another process started
      // on the row in between keeps its mark.
      recover: this.db.prepare(
        `UPDATE sessions
         SET ${END_TURN_SQL},
             turn_owner = NULL
         WHERE id = @id AND status = @read_status AND turn_owner IS @owner`,
      ),
    };
  }

  /**
   * Persist a session, without erasing a name it was given while the
   * caller was holding its copy.
   *
   * The generated title is the one field written *after* a turn returns
   * — the naming call takes a second or two and lands long after
   * `executeTurn` handed the finished session back. Every caller that
   * then saves its own snapshot (the `run` CLI's final write, the TUI's
   * model stamp) is holding a state from before that, and a plain
   * overwrite drops the name. Observed exactly that way: the title was
   * written and read back in-process, and was gone from the row once
   * the process exited.
   *
   * So the rule is the store's, not each caller's: a write that carries
   * no title does not remove one. The namer never renames a session —
   * `shouldNameSession` refuses to name a session twice — so "keep what
   * is there" is also the product behaviour. The operator can rename one
   * (`renameSession`); that title is stamped, and a copy without the
   * stamp, or with an older one, cannot write over it.
   *
   * And the status a turn set is the turn's own (`statusForSave`): a
   * save never writes a live status, and never changes the status of a
   * row a turn has marked. Only the turn's own end — `finishTurn` or
   * `releaseTurn` — moves it, and takes the mark off.
   */
  save(state: SessionState): boolean {
    return this.write(state, false);
  }

  /**
   * Mark a session `running` for the turn about to run on it, and
   * remember which process is running it, in the row itself.
   *
   * Before this the row only ever held a turn's end, written by
   * `executeTurn` once the turn returned. A turn that never got there —
   * the app closed mid-turn, the process killed or crashed — left the
   * row as it was before the turn, so a turn that had been sent and then
   * cut off looked like a session where nothing had happened. Now the
   * row says a turn is running from the moment one starts, every way the
   * turn ends replaces that (`finishTurn`, `releaseTurn`), and a mark
   * whose process is gone is cleared at the next boot
   * (`recoverInterruptedTurns`).
   *
   * Only an existing row is marked: a session nobody has saved yet (the
   * TUI's deferred first turn) gets its row from `finishTurn`, as before.
   * Returns whether a row was marked.
   */
  beginTurn(
    id: string,
    now: number = Date.now(),
    progress?: TurnProgress,
  ): boolean {
    if (this.marks === null) return false;
    const owner = serializeTurnOwner(
      turnOwnerFor(this.turnOwnerProbe, now, this.dbIdentity),
    );
    const result = this.marks.begin.run({ id, owner }) as {
      changes: number;
    };
    if (result.changes === 0) return false;
    this.ownTurns.set(id, owner);
    // A new turn replaces whatever an earlier, interrupted one left: its
    // own marker when it has one, none otherwise.
    this.progress?.set.run({
      id,
      owner,
      progress: progress === undefined ? null : serializeTurnProgress(progress),
    });
    return true;
  }

  /** Atomically reserve an idle public chat before a headless frontend resumes it. */
  claimHeadlessResume(id: string): "claimed" | "busy" | "unavailable" {
    return this.inWriteTransaction(() => {
      if (!this.isSessionSearchable(id) || this.isArchived(id)) return "unavailable";
      if (this.liveTurnElsewhere(id)) return "busy";
      return this.beginTurn(id) ? "claimed" : "unavailable";
    }, "unavailable");
  }

  /** Visibility and transcript are read from one snapshot under the frontend's turn lock. */
  loadHeadlessResume(id: string): SessionState | null {
    return this.db.transaction(() => this.isSessionSearchable(id) && !this.isArchived(id) ? this.load(id) : null)();
  }

  listReplyVersions(id: string, allowed: (state: SessionState) => boolean): ReplyListing | null {
    collectExpiredReplies(this.db);
    return this.db.transaction(() => {
      if (!this.isSessionSearchable(id) || this.isArchived(id)) return null;
      const state = this.load(id);
      if (!state || isIncognitoSession(state) || sessionBirthId(state) === "legacy" || !allowed(state)) return null;
      return listStoredReplies(this.db, state);
    })();
  }

  editReplyVersions(id: string, allowed: (state: SessionState) => boolean, edit: ReplyEdit): ReplyEditResult {
    return this.inWriteTransaction<ReplyEditResult>(() => {
      const current = this.load(id);
      if (!current || !allowed(current)) return { ok: false, code: "unavailable" };
      if (LIVE_STATUSES.has(current.status) || this.liveTurnElsewhere(id)) return { ok: false, code: "turn_in_progress" };
      const retain = !isIncognitoSession(current) && sessionBirthId(current) !== "legacy"
        && this.isSessionSearchable(id) && !this.isArchived(id);
      const result = editStoredReplies(this.db, current, edit, retain);
      if (!result.ok) return result;
      if (!this.write(result.state, false, true)) throw ROLLBACK;
      this.clearTurnProgress(id);
      return { ok: true, text: result.text };
    }, { ok: false, code: "version_changed" });
  }

  /** Never commit a copy after another connection hides, deletes or takes its source. */
  forkVisibleSession(id: string, prepare: (source: SessionState) => SessionState | null): SessionState | null {
    return this.inWriteTransaction(() => {
      if (!this.isSessionSearchable(id) || this.isArchived(id) || this.liveTurnElsewhere(id)) return null;
      const source = this.load(id);
      const copy = source && prepare(source);
      return copy && this.insertMissing([copy]).length === 1 ? copy : null;
    }, null);
  }

  /**
   * One step's checkpoint (ATO-1109): the transcript as the turn now has
   * it and the turn's progress marker, in one row write, while the row
   * still carries this store's mark for the turn. Status and title are
   * not touched: the turn's end (`finishTurn`) writes those. Returns
   * whether the row was written; a turn on a row this store did not
   * mark (a deferred first turn, a database without marks) is not
   * checkpointed.
   */
  checkpointTurn(state: SessionState, progress: TurnProgress): boolean {
    const owner = this.ownTurns.get(state.id);
    if (owner === undefined || this.progress === null) return false;
    // The loop's copy was read before the turn started: a rename or the
    // namer's title written since is only in the row, and replacing the
    // payload without it would lose it for good (`finishTurn` reads the
    // row's title to keep it).
    const progressStatements = this.progress;
    const archive = this.turnArchive();
    // One transaction with the archive rows the write adds, rolled back
    // when the guard finds the row no longer this turn's: archive rows
    // written for a payload that was never stored would not match the
    // payload that is.
    return this.inWriteTransaction(() => {
      if (!this.acceptSessionBirth(state)) return false;
      const stored = this.storedRow(state.id);
      if (dropsArchivedHistory(state, stored, archive)) {
        warnArchivedWriteSkipped(state.id);
        throw ROLLBACK;
      }
      const next = withStoredReadTaint(withStoredTrashed(withStoredArchive(withStoredTitle(state, stored), stored), stored), stored);
      const row = this.serialize(next, archive);
      const result = writeWithReplyRetention(this.db, next, () => progressStatements.checkpoint.run({
        id: state.id,
        owner,
        payload: row.payload,
        updated_at: row.updated_at,
        progress: serializeTurnProgress(progress),
      })) as { changes: number };
      if (result.changes === 0) throw ROLLBACK;
      this.invalidateSessionSearch(state.id);
      return true;
    }, false);
  }

  /**
   * The progress marker a turn left on the row (`turn-progress.ts`), or
   * `null` when there is none: no turn was cut off, or the last one
   * ended on its own.
   */
  readTurnProgress(id: string): TurnProgress | null {
    if (this.progress === null) return null;
    const row = this.progress.read.get(id) as
      | { progress: string | null }
      | undefined;
    return row === undefined ? null : parseTurnProgress(row.progress);
  }

  /** Drop a row's progress marker: its work was continued or given up on. */
  clearTurnProgress(id: string): void {
    this.progress?.clear.run(id);
  }

  /**
   * Persist the state a turn ended with, and take the turn's mark off
   * the row. Same title rule as `save`; inserts the row when there is
   * none (a deferred session's first turn, or one deleted mid-turn).
   *
   * The turn stays this store's until the write has gone through: one
   * that fails (a lock held too long, a full disk) leaves it to
   * `releaseTurn` and, at shutdown, `releaseOwnTurns` — rather than a
   * row that says `running` for as long as this process lives, under a
   * pid no sweep will ever call gone.
   */
  finishTurn(state: SessionState): void {
    if (!this.write(state, true)) return;
    this.ownTurns.delete(state.id);
    // A turn that ended on its own leaves nothing to continue; one that
    // was stopped keeps its marker (`TurnProgress`, "Lifetime").
    if (state.status !== "cancelled") this.progress?.clear.run(state.id);
  }

  /**
   * End a turn this store marked without the state it ended with — it
   * threw, or the runtime is closing under it — by writing `ending` as
   * its status. Touches the row only while it still carries this store's
   * own mark: a turn that wrote its end already, or one another process
   * has since started on the row, is left as it is. A failed write keeps
   * the turn this store's, as in `finishTurn`. Returns whether the row
   * was changed.
   */
  releaseTurn(id: string, ending: TurnEnding): boolean {
    const owner = this.ownTurns.get(id);
    if (owner === undefined || this.marks === null) return false;
    const result = this.marks.release.run({
      id,
      owner,
      ...endingParams(ending),
    }) as { changes: number };
    this.ownTurns.delete(id);
    if (result.changes > 0 && ending.status !== "cancelled") {
      this.progress?.clear.run(id);
    }
    return result.changes > 0;
  }

  /**
   * Write `ending` on every row this store still has marked: shutdown,
   * where a turn that has not written its end by now never will.
   *
   * `keepMarks` is for the top of a shutdown. The ending goes in as a
   * stand-in — right away, so a stop that turns into a kill partway
   * through teardown still leaves every row right — but the marks stay,
   * and so does this store's record of them: a turn that still gets to
   * its own end, through `finishTurn` or through `releaseTurn` when it
   * throws, replaces the stand-in with what really happened. Without it
   * the marks come off and the store forgets them, the last word before
   * it closes.
   *
   * A row whose write fails does not stop the others; the first error is
   * thrown once every row has been tried. Returns how many rows changed.
   */
  releaseOwnTurns(
    ending: TurnEnding,
    options: { keepMarks?: boolean } = {},
  ): number {
    if (this.marks === null) return 0;
    const keepMarks = options.keepMarks === true;
    const statement = keepMarks ? this.marks.standIn : this.marks.release;
    let changed = 0;
    let failure: { error: unknown } | undefined;
    for (const [id, owner] of [...this.ownTurns]) {
      try {
        const result = statement.run({
          id,
          owner,
          ...endingParams(ending),
        }) as { changes: number };
        if (result.changes > 0) changed += 1;
        if (!keepMarks) this.ownTurns.delete(id);
      } catch (err) {
        failure ??= { error: err };
      }
    }
    if (failure !== undefined) throw failure.error;
    return changed;
  }

  /**
   * Whether a live stored status on `id` is a turn that is really running
   * (issue #74 review): this store's own, or one whose owning process is
   * still alive (`isTurnOwnerGone`, the boot sweep's rule). A status a
   * crashed process left behind, or one with no mark (a database without
   * turn marks), is not. Read only; the sweep still ends such rows.
   */
  liveTurnElsewhere(id: string): boolean {
    if (this.ownTurns.has(id)) return true;
    let row: { status: string; turnOwner: string | null } | undefined;
    try {
      row = this.selectStoredBareStmt.get(id) as typeof row;
    } catch {
      return false;
    }
    if (row === undefined || !LIVE_STATUSES.has(row.status)) return false;
    return !isTurnOwnerGone(row.turnOwner, this.turnOwnerProbe, this.dbIdentity);
  }

  /**
   * The boot sweep: every row still claiming a live turn
   * (`LIVE_SESSION_STATUSES`) whose owning process is gone gets
   * `ending` — by default `INTERRUPTED_TURN_ENDING` — so lists stop
   * showing a turn nothing is running. A row a live process still owns
   * is left alone: the store is shared by every process on the state dir
   * (a second TUI window, `serve` beside a TUI), and their turns are
   * theirs. Rows this store marked itself are never touched.
   *
   * `isOwnerGone` defaults to `isTurnOwnerGone` against this process;
   * the default is only right at boot, before this process has started a
   * turn (see there). Run as one `BEGIN IMMEDIATE` transaction: it reads
   * and then writes, and a deferred one would fail outright when another
   * process committed in between instead of waiting for the lock. Returns
   * the ids it ended.
   */
  recoverInterruptedTurns(
    options: {
      isOwnerGone?: (owner: string | null) => boolean;
      ending?: TurnEnding;
    } = {},
  ): string[] {
    const marks = this.marks;
    if (marks === null) return [];
    const probe = this.turnOwnerProbe;
    const db = this.dbIdentity;
    const isOwnerGone: (owner: string | null) => boolean =
      options.isOwnerGone ?? ((owner) => isTurnOwnerGone(owner, probe, db));
    const ending = endingParams(options.ending ?? INTERRUPTED_TURN_ENDING);
    const sweep = this.db.transaction((): string[] => {
      const rows = marks.listLive.all() as Array<{
        id: string;
        status: string;
        turnOwner: string | null;
      }>;
      const recovered: string[] = [];
      for (const row of rows) {
        if (this.ownTurns.has(row.id)) continue;
        if (!isOwnerGone(row.turnOwner)) continue;
        const result = marks.recover.run({
          id: row.id,
          read_status: row.status,
          owner: row.turnOwner,
          ...ending,
        }) as { changes: number };
        if (result.changes > 0) recovered.push(row.id);
      }
      return recovered;
    });
    return sweep.immediate();
  }

  /**
   * One row write: `save` (`endsTurn` false) or a turn's own end
   * (`finishTurn`). Both keep a stored title the state does not carry;
   * only `save` is held to `statusForSave`.
   */
  private write(
    state: SessionState,
    endsTurn: boolean,
    onlyExisting = false,
  ): boolean {
    const retired = this.discardedIncognito.get(state.id);
    const birthId = sessionBirthId(state);
    if (retired?.has(birthId) || (birthId === "legacy" && retired !== undefined && retired.size > 0)) return false;
    if (isIncognitoSession(state)) {
      this.openIncognito.add(state.id);
      const mark = state.incognito!;
      if (this.issuedIncognitoMarks.has(mark)) this.ownedIncognitoMarks.set(state.id, mark.owner);
      this.setSecureDelete(true);
    }
    const archive = this.turnArchive();
    // One transaction: the archive rows the write adds and the payload
    // that counts them land together or not at all.
    return this.inWriteTransaction(() => {
      if (!this.acceptSessionBirth(state)) return false;
      const stored = this.storedRow(state.id);
      // An edit of a stored chat (rename, archive) never brings back a row
      // deleted since it was read.
      if (stored === undefined && onlyExisting) return false;
      // Without the archive, a state that is a whole transcript cannot
      // be split, and storing it in full over a row whose prefix lives in
      // the archive would make that prefix unreachable, and the next
      // write elsewhere would drop it. Skipped instead (ATO-1271).
      if (dropsArchivedHistory(state, stored, archive)) {
        warnArchivedWriteSkipped(state.id);
        return true;
      }
      const status = endsTurn
        ? state.status
        : statusForSave(state.status, stored);
      let next: SessionState =
        status === state.status ? state : { ...state, status };
      if (stored === undefined) {
        writeWithReplyRetention(this.db, next, () => this.insertStmt.run(this.serialize(next, archive)));
        this.invalidateSessionSearch(next.id);
        return true;
      }
      next = withStoredReadTaint(withStoredTrashed(withStoredArchive(withStoredTitle(next, stored), stored), stored), stored);
      const update = endsTurn ? this.finishTurnStmt : this.updateStmt;
      writeWithReplyRetention(this.db, next, () => update.run(this.serialize(next, archive)));
      this.invalidateSessionSearch(next.id);
      return true;
    }, false);
  }

  /**
   * Run `fn` in one `BEGIN IMMEDIATE` transaction, so the write lock is
   * waited for (busy timeout) up front rather than failing on an upgrade
   * from read to write. `fn` throws {@link ROLLBACK} to undo its writes
   * and return `onRollback`; any other error rolls back and propagates.
   */
  /**
   * The archive statements, creating the table when it is missing. A
   * failed attempt is retried after {@link ARCHIVE_RETRY_MS}; a table
   * another process created is picked up at once, since finding it is a
   * plain read. Call outside a statement iteration.
   */
  private turnArchive(): TurnArchiveStatements | null {
    if (this.archiveStatements !== null || this.archiveForcedOff) {
      return this.archiveStatements;
    }
    const now = Date.now();
    try {
      const exists = turnArchiveTableExists(this.db);
      if (!exists && now < this.archiveRetryAt) return null;
      if (exists || ensureTurnArchiveTable(this.db) === null) {
        this.archiveStatements = prepareTurnArchiveStatements(this.db);
        this.archiveChatLinesStmt = this.db.prepare(CHAT_LINES_WITH_ARCHIVE_SQL);
        return this.archiveStatements;
      }
    } catch {
      // Fall through: retried later.
    }
    this.archiveRetryAt = now + ARCHIVE_RETRY_MS;
    return null;
  }

  private inWriteTransaction<T>(fn: () => T, onRollback: T): T {
    try {
      return this.db.transaction(fn).immediate();
    } catch (err) {
      if (err === ROLLBACK) return onRollback;
      throw err;
    }
  }

  /**
   * What a write needs from the row it replaces, or `undefined` when
   * there is no such row.
   *
   * `json_extract` raises on a payload that is not valid JSON, and this
   * table tolerates those (see `countUnreadable`) — a corrupt row must
   * not make saving impossible, so it falls back to the columns alone
   * and reads as having no title.
   */
  private storedRow(id: string): StoredRow | undefined {
    let row:
      | {
          status: string;
          turnOwner: string | null;
          title?: unknown;
          titleSetByUserAt?: unknown;
          archivedCount?: unknown;
          chatArchived?: unknown;
          chatArchivedSetAt?: unknown;
          readTaint?: unknown;
          chatTrashed?: unknown;
          chatTrashedSetAt?: unknown;
        }
      | undefined;
    try {
      row = this.selectStoredStmt.get(id) as typeof row;
    } catch {
      row = this.selectStoredBareStmt.get(id) as typeof row;
    }
    if (row === undefined) return undefined;
    return {
      title:
        typeof row.title === "string" && row.title.trim().length > 0
          ? row.title
          : null,
      titleSetByUserAt:
        typeof row.titleSetByUserAt === "number" &&
        Number.isFinite(row.titleSetByUserAt)
          ? row.titleSetByUserAt
          : null,
      status: row.status,
      turnOwner: row.turnOwner,
      archivedCount:
        typeof row.archivedCount === "number" &&
        Number.isInteger(row.archivedCount) &&
        row.archivedCount > 0
          ? row.archivedCount
          : 0,
      // json_extract hands a JSON `true` back as 1.
      chatArchived: row.chatArchived === 1 || row.chatArchived === true,
      chatArchivedSetAt:
        typeof row.chatArchivedSetAt === "number" &&
        Number.isFinite(row.chatArchivedSetAt)
          ? row.chatArchivedSetAt
          : null,
      readTaint: parseStoredReadTaint(row.readTaint),
      // ATO-2332: the same two for the desktop's Trash (session-trashed.ts withStoredTrashed).
      chatTrashed: row.chatTrashed === 1 || row.chatTrashed === true,
      chatTrashedSetAt:
        typeof row.chatTrashedSetAt === "number" &&
        Number.isFinite(row.chatTrashedSetAt)
          ? row.chatTrashedSetAt
          : null,
    };
  }

  /**
   * Copy sessions from another state dir into this one, keeping their
   * ids: the desktop's own dir merged into the shared one (ATO-416). A
   * row whose id is already here is left exactly as it is — what this
   * store holds wins — and the copy is dropped.
   *
   * A copied row never carries a turn: no `turn_owner` is written, and a
   * live status (a turn that was running when the other dir's process
   * stopped) is ended the way the boot sweep ends one whose process is
   * gone (`INTERRUPTED_TURN_ENDING`). Otherwise the lists would show a
   * turn nothing here is running.
   *
   * One `BEGIN IMMEDIATE` transaction per call, so the write lock is
   * waited for (busy timeout) rather than failing on an upgrade while a
   * TUI or `serve` writes the same file; callers keep batches small so
   * the lock is never held for long. Returns the ids inserted.
   */
  insertMissing(states: readonly SessionState[]): string[] {
    const insert = this.db.transaction(
      (batch: readonly SessionState[]): string[] => {
        const inserted: string[] = [];
        for (const state of batch) {
          // Stored in full: archiving here would write rows for a copy
          // the `OR IGNORE` may then drop. The next write archives it.
          if (!this.acceptSessionBirth(state)) continue;
          const result = this.insertIfAbsentStmt.run(
            this.serialize(endLiveTurn(state), null),
          ) as { changes: number };
          if (result.changes > 0) {
            this.invalidateSessionSearch(state.id);
            inserted.push(state.id);
          }
        }
        return inserted;
      },
    );
    return insert.immediate(states);
  }

  /**
   * Set the operator's title on a stored session, stamped so neither the
   * namer nor a stale copy can write over it (see `save`). Returns the
   * saved state, or `null` when there is no such session. `updatedAt` is
   * left as it was: naming a chat is not activity in it, and a rename
   * should not move the row to the top of the list.
   */
  renameSession(
    id: string,
    title: string,
    now: number = Date.now(),
  ): SessionState | null {
    return this.editStored(id, (current) =>
      withUserSessionTitle(current, title, now),
    );
  }

  /**
   * ATO-1150: archive (`archived: true`) or unarchive a stored session,
   * stamped so a copy read before this cannot put the old flag back (see
   * `withStoredArchive`). Returns the saved state, or `null` when there is
   * no such session. `updatedAt` is left as it was, as for a rename:
   * putting a chat away is not activity in it.
   */
  setSessionArchived(
    id: string,
    archived: boolean,
    now: number = Date.now(),
  ): SessionState | null {
    return this.editStored(id, (current) =>
      withSessionArchived(current, archived, now),
    );
  }

  /**
   * Read, change and write back one stored session in a single
   * `BEGIN IMMEDIATE` transaction, as an update only: another process
   * cannot write or delete the row between the read and the write, and a
   * row that is gone (an incognito chat discarded, a delete) is not
   * re-inserted. `null` when there is no such row.
   */
  private editStored(
    id: string,
    edit: (current: SessionState) => SessionState,
  ): SessionState | null {
    this.turnArchive();
    return this.inWriteTransaction((): SessionState | null => {
      const current = this.load(id);
      if (current === null) return null;
      const next = edit(current);
      return this.write(next, false, true) ? next : null;
    }, null);
  }

  /**
   * ATO-2332: move a stored session to the desktop's Trash (`trashed: true`)
   * or out of it (`session-trashed.ts`); search leaves a chat in Trash out.
   * Returns the saved state, or `null` when there is no such session.
   * `updatedAt` is left as it was, as for archive.
   */
  setSessionTrashed(
    id: string,
    trashed: boolean,
    now: number = Date.now(),
  ): SessionState | null {
    return this.inWriteTransaction(() => {
      if (!this.isSessionTrashVisible(id)) return null;
      if (this.liveTurnElsewhere(id)) throw new SessionTurnInProgressError();
      return this.editStored(id, (current) => withSessionTrashed(
        current, trashed, Math.max(now, (readSessionTrashedSetAt(current.metadata) ?? -1) + 1),
      ));
    }, null);
  }

  /** Trash admission reads only visibility metadata, never a private transcript. */
  isSessionTrashVisible(id: string): boolean {
    const row = this.trashVisibilityStmt.get(id) as
      { id: string; incognitoType: unknown; metadata: unknown } | undefined;
    return row !== undefined && classifySessionForSearch(row) !== null;
  }

  /**
   * ATO-2474: the chats in Trash, newest move first, at most `limit`
   * (`session-trash-list.ts`). Every summary page leaves them out.
   */
  listTrashed(options: number | TrashedListOptions = TRASHED_LIST_MAX): TrashedSessionSummary[] {
    this.trashedListStmt ??= this.db.prepare(TRASHED_LIST_SQL);
    const opts = typeof options === "number" ? { limit: options } : options;
    const limit = opts.limit ?? TRASHED_LIST_MAX;
    const bound = typeof limit === "number" && !Number.isNaN(limit)
      ? Math.max(0, Math.min(TRASHED_LIST_MAX, Math.trunc(limit))) : 0;
    const rows = this.trashedListStmt.all({ limit: bound,
      workingDir: opts.workingDir ?? null, exactId: opts.exactId ?? null,
      idPrefix: opts.idPrefix ?? null }) as TrashedRow[];
    return rows.map(toTrashedSummary);
  }

  /** Restore only the public birth/event/folder that the caller selected. */
  restoreSessionFromTrash(snapshot: TrashedSessionSummary, now = Date.now()): SessionState | null {
    return this.inWriteTransaction(() => {
      const current = this.listTrashed({ limit: 1, exactId: snapshot.id, workingDir: snapshot.workingDir })[0];
      if (!current || current.birthId !== snapshot.birthId || current.trashedAt !== snapshot.trashedAt) return null;
      return this.setSessionTrashed(snapshot.id, false, now);
    }, null);
  }

  load(id: string): SessionState | null {
    const archive = this.turnArchive();
    // One read transaction, so the payload and the archived turns it
    // counts come from the same snapshot of the file.
    const state = this.db.transaction((): SessionState | null => {
      const row = this.selectStmt.get(id) as StoredPayloadRow | undefined;
      if (!row) return null;
      return this.readPayload(row, archive);
    })();
    return state === null || this.projectStore === undefined ? state : this.projectStore.load(state);
  }

  /** A live turn started by any process from this folder. */
  liveFolderTurn(folder: string): boolean {
    const rows = this.db.prepare(`SELECT id FROM sessions WHERE working_dir = ? AND status IN (${LIVE_STATUS_SQL_LIST})`).all(folder) as { id: string }[];
    return rows.some(({ id }) => this.liveTurnElsewhere(id));
  }

  /** Live owners of a bound project, including chats running in a worktree. */
  liveProjectTurn(folder: string, projectId: string): string | null {
    const rows = this.db.prepare(`
      SELECT id FROM sessions
      WHERE status IN (${LIVE_STATUS_SQL_LIST}) AND json_valid(payload)
        AND (json_extract(payload, '$.projectRef.id') = @projectId
          OR (working_dir = @folder AND json_type(payload, '$.incognito') = 'object'))
    `).all({ folder, projectId }) as { id: string }[];
    return rows.find(({ id }) => this.liveTurnElsewhere(id))?.id ?? null;
  }

  listByWorkingDir(workingDir: string, limit = 25): SessionState[] {
    const archive = this.turnArchive();
    return this.db.transaction((): SessionState[] => {
      const rows = this.listByWorkingDirStmt.all(
        workingDir,
        limit,
      ) as StoredPayloadRow[];
      return this.readPayloads(rows, archive);
    })();
  }

  /**
   * Return the most recently updated sessions across all working dirs.
   * Used by the TUI session picker so the operator can jump between
   * ongoing threads from any project root.
   */
  listRecent(limit = 25): SessionState[] {
    const archive = this.turnArchive();
    return this.db.transaction((): SessionState[] => {
      const rows = this.listRecentStmt.all(limit) as StoredPayloadRow[];
      return this.readPayloads(rows, archive);
    })();
  }

  /**
   * One page of list rows, newest first, projected in SQL (see
   * `session-summary-page.ts`). `after` resumes from the cursor a
   * previous page ended on — `sessionSummaryCursorAfter(page)` builds
   * it — so walking the table costs the same per page however deep the
   * walk goes.
   *
   * There is deliberately no whole-table reader. This query used to run
   * without a LIMIT on the theory that the rail windows its own rows,
   * and it does — but better-sqlite3 is synchronous, so the read froze
   * the Ink thread for as long as it took: 30 ms at 1 100 stored rows,
   * 170 ms at 6 600, 540 ms at 22 000, on every boot, every switch and
   * the end of every turn. A caller that wants more than one page asks
   * for the next one.
   *
   * Rows whose payload is not valid JSON or whose `turns` is not an
   * array are left out, as are rows nobody has spoken to;
   * `countUnreadable` says how many of the first kind there are.
   */
  listSummaryPage(options: SessionSummaryPageOptions): SessionSummary[] {
    const stmt = options.after
      ? this.summaryNextPageStmt
      : this.summaryFirstPageStmt;
    const rows = stmt.all(summaryPageParams(options)) as SummaryRow[];
    return rows.map(toSummary);
  }

  /**
   * The user messages and closing replies of one stored session, in
   * order — what the profile's name check reads (ATO-199). Projected in
   * SQL, so a long transcript's tool output is never parsed; empty for
   * an unknown id or a payload that will not parse.
   */
  listChatLines(id: string): SessionChatLine[] {
    this.turnArchive();
    const stmt = this.archiveChatLinesStmt ?? this.chatLinesStmt;
    return stmt.all({ id }) as SessionChatLine[];
  }

  /**
   * Full-text search over the user messages and closing replies of every
   * stored session (ATO-1149). The index is created on the first call and
   * brought up to date by each one; see `session-search.ts`. Throws
   * `SessionSearchUnavailableError` when the index cannot be created.
   */
  searchTranscripts(options: SessionSearchOptions): SessionSearchResult {
    if (this.searchIndexNeedsReset) this.syncTranscriptIndex(0);
    return this.transcriptIndex().search(options);
  }

  /** Cheap cache stamp, including changes committed through another connection. */
  sessionSearchVersion(): string {
    return this.searchClosed ? `closed:${this.searchGeneration}`
      : `${this.searchGeneration}:${this.db.pragma("data_version", { simple: true })}`;
  }

  /** Live transcript stamp; the picker checks admission separately before reusing text. */
  sessionSearchUpdatedAt(id: string): number | undefined {
    if (this.searchClosed) return undefined;
    const row = this.db.prepare("SELECT updated_at AS updatedAt FROM sessions WHERE id = ?").get(id) as {updatedAt: number} | undefined;
    return row?.updatedAt;
  }

  /** Eligibility is checked before reading text or admitting a title/hit to a cache. */
  isSessionSearchable(id: string): boolean {
    return !this.searchClosed && searchableSessionSource(this.db, id) !== null;
  }

  subscribeSessionSearch(listener: (sessionId?: string, before?: string, after?: string) => void): () => void {
    this.searchListeners.add(listener);
    return () => { this.searchListeners.delete(listener); };
  }

  private notifySessionSearch(sessionId?: string, before?: string, after?: string): void {
    for (const listener of this.searchListeners) listener(sessionId, before, after);
  }

  private invalidateSessionSearch(id: string): void {
    const before = this.sessionSearchVersion();
    this.searchGeneration += 1;
    const after = this.sessionSearchVersion();
    // Remove the old index even if a privacy change kept updatedAt unchanged.
    // This runs in the session write transaction; private text is never copied.
    try {
      forgetSessionSearchRows(this.db, id);
    } catch {
      // Search is derived data. Its failure must not roll back the chat.
      this.searchIndex = null;
      this.searchIndexNeedsReset = true;
      try {
        // A missing state row is a durable rebuild marker and hides stale hits.
        this.db.prepare("DELETE FROM session_search_state WHERE session_id = ?").run(id);
        this.searchIndexNeedsReset = false;
      } catch { /* Keep search unavailable until a later sync can reset it. */ }
    }
    // A failed cleanup and failed retry marker require a global rebuild, not an ID refresh.
    this.notifySessionSearch(this.searchIndexNeedsReset ? undefined : id, before, after);
  }

  /**
   * Bring the search index up to date by at most `budget` changed
   * sessions and say how many are left (ATO-1659). With
   * {@link matchTranscripts} it lets a caller spread the sync over
   * several ticks instead of paying it inside one search. Throws
   * `SessionSearchUnavailableError` when the index cannot be created.
   */
  syncTranscriptIndex(budget: number, sessionId?: string): number {
    if (this.searchIndexNeedsReset) {
      this.db.exec("DELETE FROM session_search_state");
      this.searchIndexNeedsReset = false;
    }
    return this.transcriptIndex().sync(budget, sessionId);
  }

  /**
   * {@link searchTranscripts} without the sync first: hits from what is
   * indexed now. Throws `SessionSearchUnavailableError` when the index
   * cannot be created.
   */
  matchTranscripts(options: SessionSearchOptions): SessionSearchHit[] {
    if (this.searchIndexNeedsReset) throw new Error("session search rebuild pending");
    return this.transcriptIndex().match(options);
  }

  private transcriptIndex(): SessionSearchIndex {
    this.searchIndex ??= new SessionSearchIndex(this.db, (id) =>
      this.listChatLines(id),
    );
    return this.searchIndex;
  }

  /**
   * `listChatLines` for a session search may show, and nothing for one it
   * may not (incognito, a Fusion worker, an internal session; see
   * `classifySessionForSearch`) or one that is not stored. What the agent's
   * `memory.sessions.search` reads a hit through.
   */
  listSearchableChatLines(id: string): SessionChatLine[] {
    if (searchableSessionSource(this.db, id) === null) return [];
    return this.listChatLines(id);
  }

  /** Rows whose payload is not valid JSON — the ones every reader skips. */
  countUnreadable(): number {
    const row = this.countUnreadableStmt.get() as { n: number };
    return row.n;
  }

  /** Skips recorded by `load` / `listRecent` / `listByWorkingDir` so far. */
  get unreadableRowsSkipped(): number {
    return this.unreadableSkips;
  }

  /**
   * Column-only projection of the most recently updated sessions.
   * `os.fs.locate_project` calls this on demand (potentially inside a
   * pure_read fan-out batch), so it must not pay `listRecent`'s
   * JSON.parse of every full session payload — `working_dir` and
   * `updated_at` already live as columns.
   */
  listRecentWorkingDirs(limit = 25): RecentWorkingDirRow[] {
    return this.listRecentDirsStmt.all(limit) as RecentWorkingDirRow[];
  }

  /**
   * The mark a new incognito chat carries (ATO-586), owned by this
   * process in this database file — what `sweepOrphanIncognito` judges.
   */
  newIncognitoMark(now: number = Date.now()): IncognitoMark {
    const mark = newIncognitoMark(this.turnOwnerProbe, now, this.dbIdentity);
    this.issuedIncognitoMarks.add(mark);
    return mark;
  }

  hasSession(id: string): boolean {
    return this.storedRow(id) !== undefined;
  }

  /** Whether the stored row `id` is an incognito chat. */
  isIncognito(id: string): boolean {
    return storedSessionIsIncognito(this.db, id);
  }

  /** The stored chat's privacy, or null if the row is absent or unreadable. */
  getSessionPrivacy(id: string): boolean | null {
    const row = this.db.prepare(`
      SELECT json_type(payload, '$.incognito') IN ('object', 'array') AS incognito
      FROM sessions WHERE id = ? AND CASE WHEN json_valid(payload) THEN json_type(payload) = 'object' ELSE 0 END
    `).get(id) as { incognito: number | null } | undefined;
    return row === undefined ? null : row.incognito === 1;
  }

  /** One snapshot binds optional usage persistence to the stored chat's birth and privacy. */
  getSessionUsageIdentity(id: string): { birthId: string; incognito: boolean } | null {
    const row = this.db.prepare(`
      SELECT ${STORED_BIRTH} AS birthId,
        json_type(payload, '$.incognito') IN ('object', 'array') AS incognito
      FROM sessions WHERE id = ? AND CASE WHEN json_valid(payload) THEN json_type(payload) = 'object' ELSE 0 END
    `).get(id) as { birthId: string; incognito: number | null } | undefined;
    return row === undefined ? null : { birthId: row.birthId, incognito: row.incognito === 1 };
  }

  /** Ordinary goals from the same recent window as listRecent, without loading transcripts. */
  listRecentGoals(limit: number): Pick<SessionState, "id" | "metadata">[] {
    const rows = this.db.prepare(`
      SELECT id, json_extract(payload, '$.metadata.goal') AS goal
      FROM (
        SELECT id, payload, updated_at FROM sessions ORDER BY updated_at DESC, id DESC LIMIT ?
      )
      WHERE CASE WHEN json_valid(payload) THEN
        json_type(payload, '$.metadata.goal') = 'object'
        AND json_type(payload, '$.incognito') IS NOT 'object'
        AND json_type(payload, '$.incognito') IS NOT 'array'
      ELSE 0 END
      ORDER BY updated_at DESC, id DESC
    `).all(limit) as { id: string; goal: string }[];
    return rows.map(({ id, goal }) => ({ id, metadata: { goal: JSON.parse(goal) as unknown } }));
  }

  /** The saved fields needed for egress and provider policy, without the transcript. */
  loadPolicySubject(id: string): { workingDir: string; metadata?: Record<string, unknown> } | null {
    const row = this.db.prepare(`
      SELECT json_extract(payload, '$.workingDir') AS workingDir,
        CASE WHEN json_type(payload, '$.metadata') = 'object' THEN json_extract(payload, '$.metadata') END AS metadata
      FROM sessions WHERE id = ? AND CASE WHEN json_valid(payload) THEN json_type(payload) = 'object' ELSE 0 END
    `).get(id) as { workingDir: unknown; metadata: string | null } | undefined;
    if (typeof row?.workingDir !== "string") return null;
    return row.metadata === null
      ? { workingDir: row.workingDir }
      : { workingDir: row.workingDir, metadata: JSON.parse(row.metadata) as Record<string, unknown> };
  }

  /** Runtime task guard, including chats whose owner died since boot. */
  isOrphanIncognito(id: string): boolean {
    return storedIncognitoOwnerGone(this.db, id, this.turnOwnerProbe, this.dbIdentity, this.ownedIncognitoMarks.get(id));
  }

  /**
   * Whether the stored row `id` is archived (`metadata.archived: true`,
   * ATO-1150), read in SQL so the payload is not parsed. The terminal's
   * history search uses it to keep archived chats out, as the rail does
   * (ATO-1510).
   */
  isArchived(id: string): boolean {
    return this.db.prepare(IS_ARCHIVED_SQL).get(id) !== undefined;
  }

  /**
   * Delete the incognito chats whose owning process is gone — the app
   * was killed or crashed before it could close them. Boot only, before
   * this process opens one of its own (see `orphanIncognitoSessionIds`).
   * Returns the deleted ids so the caller can remove their trace files.
   *
   * `beforeDelete` runs for each chat before its row goes (ATO-1547: the
   * runtime drops the chat's tasks there). When it throws or returns false, that chat is
   * kept for the next start, so a crash or a locked file between the two
   * never leaves the tasks behind with no chat left to find them by.
   */
  async sweepOrphanIncognito(beforeDelete?: (id: string) => boolean | void | Promise<boolean | void>): Promise<string[]> {
    const ids = orphanIncognitoSessionIds(
      this.db,
      this.turnOwnerProbe,
      this.dbIdentity,
    );
    const deleted: string[] = [];
    for (const id of ids) {
      if (beforeDelete) {
        try {
          if (await beforeDelete(id) === false) continue;
        } catch {
          continue;
        }
      }
      this.delete(id);
      deleted.push(id);
    }
    return deleted;
  }

  /** Read-only host admission for a factory-owned deferred session; never revives a deleted birth. */
  canAcceptSessionBirth(state: SessionState): boolean {
    // load() can also return null for an unreadable row: it is not a new chat.
    return this.selectStmt.get(state.id) === undefined && this.acceptSessionBirth(state);
  }

  /** Timestamps are descriptive; only the opaque birth identity authorizes writes. */
  private acceptSessionBirth(state: SessionState): boolean {
    const birthId = sessionBirthId(state);
    const retired = this.discardedIncognito.get(state.id);
    if (retired?.has(birthId) || (birthId === "legacy" && retired !== undefined && retired.size > 0)) return false;
    const statements = this.sessionTombstones();
    if (statements.exists.get(state.id, birthId, birthId) !== undefined) return false;
    const current = statements.currentBirth.get(state.id) as { birthId: string } | undefined;
    return current === undefined || current.birthId === birthId;
  }

  private sessionTombstones(): SessionTombstoneStatements {
    if (this.tombstoneStatements !== null) return this.tombstoneStatements;
    this.db.exec(TOMBSTONE_SCHEMA);
    const hasBirthColumn = () => (this.db.prepare("PRAGMA table_info(session_tombstones)").all() as { name: string }[])
      .some(column => column.name === "birth_id");
    if (!hasBirthColumn()) this.db.transaction(() => {
      if (hasBirthColumn()) return; // Another connection may have migrated while we waited.
      this.db.exec("ALTER TABLE session_tombstones RENAME TO session_tombstones_legacy");
      this.db.exec(TOMBSTONE_SCHEMA);
      this.db.exec("INSERT INTO session_tombstones (id, birth_id, deleted_at) SELECT id, 'legacy', deleted_at FROM session_tombstones_legacy");
      this.db.exec("DROP TABLE session_tombstones_legacy");
    }).immediate();
    return this.tombstoneStatements = {
      remember: this.db.prepare(`INSERT OR IGNORE INTO session_tombstones (id, birth_id, deleted_at) SELECT id, ${STORED_BIRTH}, ? FROM sessions WHERE id = ?`),
      exists: this.db.prepare("SELECT 1 FROM session_tombstones WHERE id = ? AND (birth_id = ? OR ? = 'legacy')"),
      currentBirth: this.db.prepare(`SELECT ${STORED_BIRTH} AS birthId FROM sessions WHERE id = ?`),
      prune: this.db.prepare("DELETE FROM session_tombstones WHERE deleted_at < ?"),
    };
  }

  delete(id: string): void {
    const incognito = this.openIncognito.has(id) || storedSessionIsIncognito(this.db, id);
    if (incognito) this.setSecureDelete(true);
    let before: string | undefined, after: string | undefined;
    let discardedBirth: string | undefined;
    this.db.transaction(() => {
      before = this.sessionSearchVersion();
      if (incognito) discardedBirth = (this.sessionTombstones().currentBirth.get(id) as { birthId: string } | undefined)?.birthId;
      const now = Date.now();
      this.sessionTombstones().prune.run(now - SESSION_TOMBSTONE_TTL_MS);
      // Private deletion records no private birth, but must retain the
      // tombstones of earlier public births that happened to reuse this id.
      if (!incognito) this.sessionTombstones().remember.run(now, id);
      this.deleteStmt.run(id);
      this.archiveStatements?.clear.run(id);
      // A deleted chat's text leaves the search index with it.
      forgetSessionSearchRows(this.db, id);
      this.searchGeneration += 1;
      after = this.sessionSearchVersion();
    })();
    this.notifySessionSearch(id, before, after);
    if (!incognito) return;
    if (discardedBirth !== undefined) {
      const retired = this.discardedIncognito.get(id) ?? new Set<string>();
      retired.add(discardedBirth);
      this.discardedIncognito.set(id, retired);
    }
    this.openIncognito.delete(id);
    this.ownedIncognitoMarks.delete(id);
    // ATO-586: the zeroed pages reach the database file and the WAL that
    // still holds the chat's earlier pages is emptied. A reader holding
    // an older snapshot can keep frames until the next checkpoint.
    try {
      this.db.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      /* best effort: the automatic checkpoint gets there later */
    }
    if (this.openIncognito.size === 0) this.setSecureDelete(false);
  }

  private setSecureDelete(on: boolean): void {
    if (this.secureDelete === on) return;
    try {
      this.db.pragma(`secure_delete = ${on ? "ON" : "OFF"}`);
      this.secureDelete = on;
    } catch {
      /* a closed or busy handle: the next write tries again */
    }
  }

  /**
   * The live `better-sqlite3` handle, for the startup retention pass
   * (`pruneSessions`). The same connection on purpose: a second one
   * would sit behind this one's WAL write lock for the whole prune,
   * which is exactly the boot-time stall the batching exists to avoid.
   *
   * Do not stash the handle outside the runtime — its lifetime belongs
   * to this store and it dies with `close()`.
   */
  getDatabaseHandleForRetention(): Database.Database {
    return this.db;
  }

  close(): void {
    this.searchClosed = true;
    this.searchGeneration += 1;
    this.searchIndex = null;
    this.notifySessionSearch();
    this.searchListeners.clear();
    this.db.close();
  }

  /**
   * Parse one stored payload, or `null` when it will not parse. A row
   * that is not JSON — a truncated write, a hand edit — used to throw
   * out of every list and empty the rail; now it is skipped and counted.
   *
   * The status comes from the column, not the payload: `beginTurn` moves
   * only the column (rewriting a whole transcript to flip one word at
   * every turn start is not worth it), so the payload's copy can be a
   * turn behind.
   */
  private readPayload(
    row: StoredPayloadRow,
    archive: TurnArchiveStatements | null,
  ): SessionState | null {
    let state: SessionState;
    try {
      const raw: unknown = JSON.parse(row.payload);
      if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
        // The archived prefix goes back in front before the checkpoint
        // is checked against the transcript (ATO-1271).
        const record = raw as Record<string, unknown>;
        const id = typeof row.id === "string" ? row.id : record.id;
        if (typeof id === "string") {
          restoreArchivedTurns(archive, id, record);
        }
        state = normalizeSessionState(raw);
        if (carriesArchivedTurnsMarker(record)) {
          // Loaded without the archive: only the tail is here, which no
          // checkpoint matches. Keep the stored checkpoint and rolling
          // summary as they are, so a save of this tail does not drop
          // them; every reader validates them and sees none (ATO-1271).
          state = keepStoredCheckpoint(state, record);
        }
      } else {
        state = normalizeSessionState(raw);
      }
    } catch {
      this.unreadableSkips += 1;
      return null;
    }
    return typeof row.status === "string"
      ? { ...state, status: row.status as SessionStatus }
      : state;
  }

  private readPayloads(
    rows: StoredPayloadRow[],
    archive: TurnArchiveStatements | null,
  ): SessionState[] {
    const states: SessionState[] = [];
    for (const row of rows) {
      const state = this.readPayload(row, archive);
      // An incognito chat (ATO-586) is never listed; `load` by id still
      // answers for it.
      if (state && !isIncognitoSession(state)) states.push(state);
    }
    return states;
  }

  /**
   * The row for `state`. With the archive on, the turns a compaction
   * covers are written to it (once each) and left out of the payload,
   * which then carries only the rest and a marker counting them
   * (`turn-archive.ts`, ATO-1271). Writes archive rows, so callers run it
   * inside the transaction that writes the row. `archive` null stores the
   * transcript in full.
   *
   * A state that still carries a marker was loaded without the archive:
   * its `turns` are only the tail, so it is written back as it is, marker
   * and all, and the archive is not touched. Comparing that tail with the
   * archived rows would find them unrelated and drop them.
   */
  private serialize(
    state: SessionState,
    archive: TurnArchiveStatements | null,
  ): Record<string, unknown> {
    const persistable = stripEphemeral(state) as SessionState & {
      [ARCHIVED_TURNS_KEY]?: unknown;
    };
    if (carriesArchivedTurnsMarker(persistable)) {
      return {
        id: persistable.id,
        working_dir: persistable.workingDir,
        status: persistable.status,
        payload: JSON.stringify(persistable),
        created_at: persistable.createdAt,
        updated_at: persistable.updatedAt,
      };
    }
    const archived =
      archive !== null ? syncTurnArchive(archive, persistable) : 0;
    // Only a malformed marker can be left here (a valid one returned
    // above); drop it so it cannot miscount.
    const { [ARCHIVED_TURNS_KEY]: _marker, ...rest } = persistable;
    const payload =
      archived === 0
        ? JSON.stringify(rest)
        : JSON.stringify({
            ...rest,
            turns: persistable.turns.slice(archived),
            [ARCHIVED_TURNS_KEY]: archivedTurnsMarker(
              persistable.turns,
              archived,
            ),
          });
    return {
      id: persistable.id,
      working_dir: persistable.workingDir,
      status: persistable.status,
      payload,
      created_at: persistable.createdAt,
      updated_at: persistable.updatedAt,
    };
  }
}

/** `state` with the checkpoint fields of the stored payload put back. */
function keepStoredCheckpoint(
  state: SessionState,
  record: Record<string, unknown>,
): SessionState {
  const next: SessionState = { ...state };
  delete next.compactionWarning;
  if (record.compaction !== undefined) {
    next.compaction = record.compaction as SessionState["compaction"];
  }
  if (record.rollingSummary !== undefined) {
    next.rollingSummary = record.rollingSummary as SessionState["rollingSummary"];
  }
  return next;
}

/** `state` with a live status ended as an interrupted turn; others as they are. */
function endLiveTurn(state: SessionState): SessionState {
  if (!LIVE_STATUSES.has(state.status)) return state;
  return {
    ...state,
    status: INTERRUPTED_TURN_ENDING.status,
    lastError: INTERRUPTED_TURN_ENDING.lastError ?? state.lastError,
  };
}

/**
 * Give a `sessions` table made before turn marks existed its
 * `turn_owner` column. Additive and nullable, so every existing row
 * reads as "no turn running" and an older binary sharing the file is
 * unaffected. Two processes can open an old file at once; the one that
 * loses the race to add the column finds it there.
 *
 * Adding it takes the write lock, which the first open after an upgrade
 * may not get — another process mid-`VACUUM` past the busy timeout — or
 * the write can fail: a database file this process may only read opens,
 * reads and passes the schema check above, and refuses only this. That
 * must not keep the runtime from starting: the store runs without turn
 * marks (`turnMarksUnavailable`) and the next open tries again. Returns
 * why the column is missing, or `null`.
 */
function ensureTurnOwnerColumn(db: Database.Database): string | null {
  try {
    const columns = db.prepare(`PRAGMA table_info(sessions)`).all() as Array<{
      name: string;
    }>;
    if (columns.some((column) => column.name === "turn_owner")) return null;
    db.exec(`ALTER TABLE sessions ADD COLUMN turn_owner TEXT`);
    return null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return /duplicate column/i.test(message) ? null : message;
  }
}

/**
 * ATO-1150: `next` with the stored archive flag where `next` should not
 * replace it: the stored row was archived or unarchived (it has a stamp)
 * and `next` carries no stamp or an older one, so it is a copy read
 * before that. Shared by every write that replaces a row's payload.
 */
function withStoredArchive(
  next: SessionState,
  stored: StoredRow | undefined,
): SessionState {
  if (stored === undefined || stored.chatArchivedSetAt === null) return next;
  const nextAt = readSessionArchivedSetAt(next.metadata);
  if (nextAt !== null && nextAt >= stored.chatArchivedSetAt) return next;
  return {
    ...next,
    metadata: withArchivedMetadata(
      next.metadata,
      stored.chatArchived,
      stored.chatArchivedSetAt,
    ),
  };
}

/**
 * `next` with the read taint the stored row carries intersected into its
 * own (issue #74): a copy read before a tool, a Fusion worker or a move
 * tainted the row (a turn's own copy, another process) never writes the
 * taint away. Shared by every write that replaces a row's payload.
 */
function withStoredReadTaint(
  next: SessionState,
  stored: StoredRow | undefined,
): SessionState {
  return stored === undefined ? next : withReadTaintFrom(next, stored.readTaint);
}

/**
 * The stamp a row's `payload -> '$.metadata.providerReadTaint'` names:
 * `undefined` for none, the parsed JSON otherwise (an unreadable one is
 * kept as it is, and reading it fails closed).
 */
function parseStoredReadTaint(raw: unknown): unknown {
  if (typeof raw !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed === null ? undefined : parsed;
  } catch {
    return raw;
  }
}

/**
 * `next` with the title the stored row carries where `next` should not
 * replace it: the operator's stamped name over any copy without the
 * stamp or with an older one, and any stored title over a copy with
 * none. Shared by every write that replaces a row's payload.
 */
function withStoredTitle(
  next: SessionState,
  stored: StoredRow | undefined,
): SessionState {
  if (stored === undefined) return next;
  const storedUserAt = stored.titleSetByUserAt;
  const nextUserAt = readUserTitleSetAt(next.metadata);
  if (
    stored.title !== null &&
    storedUserAt !== null &&
    (nextUserAt === null || nextUserAt < storedUserAt)
  ) {
    // The operator's name outranks any copy read before the rename —
    // a turn that was running, the namer's late answer, a TUI stamp —
    // whatever title that copy carries.
    return {
      ...next,
      metadata: {
        ...next.metadata,
        [SESSION_TITLE_METADATA_KEY]: stored.title,
        [SESSION_TITLE_USER_SET_AT_KEY]: storedUserAt,
      },
    };
  }
  if (
    stored.title !== null &&
    readSessionTitle(next.metadata) === null
  ) {
    return {
      ...next,
      metadata: {
        ...next.metadata,
        [SESSION_TITLE_METADATA_KEY]: stored.title,
      },
    };
  }
  return next;
}

import type { SessionStore } from "../session/session-store.js";
import type { SessionState } from "../session/session-state.js";
import { sessionSummaryCursorAfter, type SessionSummaryCursor } from "../session/session-summary-page.js";
import { readSessionArchived } from "../session/session-archived.js";
import { readSessionTrashed } from "../session/session-trashed.js";

export type LatestChatStore = Pick<SessionStore, "load" | "listSummaryPage" | "isSessionSearchable">;

/** Page past excluded chats, preferring cwd when given, else the newest anywhere. */
export function latestActiveChat(store: LatestChatStore, cwd?: string, requireUser = false): SessionState | null {
  let after: SessionSummaryCursor | undefined;
  let fallback: SessionState | null = null;
  while (true) {
    const page = store.listSummaryPage({ limit: 200, excludeArchived: true, ...(after ? { after } : {}) });
    for (const row of page) {
      if (row.archived || !store.isSessionSearchable(row.id)) continue;
      if (fallback !== null && cwd !== undefined && row.workingDir !== cwd) continue;
      const state = store.load(row.id);
      if (!state || readSessionArchived(state.metadata) || readSessionTrashed(state.metadata)) continue;
      if (requireUser && !state.turns.some(turn => turn.kind === "user")) continue;
      if (cwd === undefined || state.workingDir === cwd) return state;
      fallback ??= state;
    }
    if (page.length < 200) return fallback;
    after = sessionSummaryCursorAfter(page) ?? undefined;
  }
}

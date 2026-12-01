import type { SessionState } from "../session/session-state.js";
import type { SessionStore } from "../session/session-store.js";
import { sessionSummaryCursorAfter, type SessionSummaryCursor } from "../session/session-summary-page.js";
import { projectDecisionOriginRefusal } from "./project-decision-origin.js";

/** What `run --resume` / `--continue` reads from the store. */
export type ResumeSessionStore = Pick<SessionStore, "load" | "listSummaryPage" | "isSessionSearchable" | "isArchived" | "liveTurnElsewhere">;

/**
 * The saved chat `run --resume <id>` or `run --continue` goes on with
 * (ATO-2307). `latest` (`--continue`, like `claude --continue`) is the
 * newest chat that ran in `cwd`, never a chat from another folder; an
 * id may be a unique prefix, as in `share --session`. The chat keeps
 * its own working folder.
 */
export function loadResumeSession(
  store: ResumeSessionStore,
  wanted: string,
  cwd: string,
): SessionState | { error: string } {
  if (projectDecisionOriginRefusal() !== undefined) return { error: "Resuming chats requires the operator's own terminal." };
  const missing = { error: `no chat with id ${wanted}` };
  let id = wanted !== "latest" && store.isSessionSearchable(wanted) && !store.isArchived(wanted) ? wanted : null;
  if (id === null) {
    let after: SessionSummaryCursor | undefined;
    const matches: string[] = [];
    for (let n = 0; n < 100; n++) {
      const page = store.listSummaryPage({ limit: 200, excludeArchived: true, ...(after ? { after } : {}) });
      for (const row of page) {
        if (row.archived || !store.isSessionSearchable(row.id) || store.isArchived(row.id)) continue;
        if (wanted === "latest" ? row.workingDir === cwd : row.id.startsWith(wanted)) matches.push(row.id);
        if (wanted === "latest" && matches.length > 0) break;
      }
      if ((wanted === "latest" && matches.length > 0) || matches.length > 1 || page.length < 200) break;
      after = sessionSummaryCursorAfter(page) ?? undefined;
    }
    if (matches.length > 1) return { error: `${wanted} matches more than one chat; give more of the id` };
    if (matches.length === 0) return wanted === "latest" ? { error: `there is no saved chat in ${cwd} to continue` } : missing;
    id = matches[0]!;
  }
  if (!store.isSessionSearchable(id) || store.isArchived(id)) return missing;
  if (store.liveTurnElsewhere(id)) return { error: "the chat is already in use" };
  const session = store.load(id);
  return session ?? missing;
}

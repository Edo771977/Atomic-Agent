import { SessionTurnInProgressError } from "../../session/session-store.js";
import type { TurnController } from "../../runtime/turn-controller.js";
import type { SessionStore } from "../../session/session-store.js";
import type { TrashedSessionSummary } from "../../session/session-trash-list.js";

/**
 * ATO-2474: `/sessions --deleted` and `/sessions --restore <n|id>`.
 *
 * A chat moved to Trash (from the desktop's sidebar, or
 * `POST /api/sessions/{id}/trashed`) is left out of the rail, the picker,
 * search and every other list, as a deleted chat would be. This is the one
 * place the terminal shows them, and the way back: like Gemini CLI's
 * `/chat list` and `/chat resume <tag>`, a numbered list in the chat and a
 * command that takes a number from it (or the id, or a unique start of it).
 * Restore clears the flag only; the chat keeps its place, title and folder.
 */

export type SessionsTrashRequest =
  | { readonly verb: "list" }
  | { readonly verb: "restore"; readonly target: string };

export const SESSIONS_USAGE =
  "usage: /sessions (switch chats) · /sessions --deleted (chats in Trash) · /sessions --restore <number or id>";

/**
 * What `/sessions <args>` asks for: the picker (no args), a Trash request,
 * or the usage line for anything else.
 */
export function parseSessionsArgs(
  args: string,
): { picker: true } | { trash: SessionsTrashRequest } | { usage: string } {
  const words = args.trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return { picker: true };
  const flag = words[0]!.toLowerCase();
  if ((flag === "--deleted" || flag === "--trash") && words.length === 1) {
    return { trash: { verb: "list" } };
  }
  if (flag === "--restore") {
    if (words.length !== 2) return { usage: "usage: /sessions --restore <number or id> (see /sessions --deleted)" };
    return { trash: { verb: "restore", target: words[1]! } };
  }
  return { usage: SESSIONS_USAGE };
}

type TrashStore = Pick<SessionStore, "listTrashed" | "restoreSessionFromTrash" | "liveTurnElsewhere">;

export interface SessionsTrashContext {
  turnController: Pick<TurnController, "isBusy" | "enqueue">;
  /** Numbered rows last shown in this issuing chat, never a freshly ordered list. */
  listing?: readonly TrashedSessionSummary[];
  /** Optional narrower caller scope; the local operator can use the whole profile. */
  workingDir?: string;
  /** Rechecked inside the queue before any mutation or reply. */
  stillActive?: () => boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The name a list shows: the title, else the first message, else the id. */
export function trashedChatName(row: TrashedSessionSummary): string {
  const raw = row.title ?? row.firstPrompt ?? "";
  const line = raw.replace(/\s+/g, " ").trim();
  if (!line) return `chat ${row.id.slice(0, 8)}`;
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

/** "today", "yesterday", "5 days ago"; "" for an unknown date. */
export function trashedAgo(trashedAt: number | null, now: number): string {
  if (trashedAt === null) return "";
  const days = Math.floor(Math.max(0, now - trashedAt) / DAY_MS);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** The text `/sessions --deleted` writes in the chat. */
export function formatTrashList(rows: readonly TrashedSessionSummary[], now: number): string {
  if (rows.length === 0) return "Trash is empty.";
  const head = rows.length === 1 ? "1 chat in Trash:" : `${rows.length} chats in Trash, newest first:`;
  const lines = rows.map((row, i) => {
    const ago = trashedAgo(row.trashedAt, now);
    return `  ${i + 1}. ${trashedChatName(row)}${ago ? ` · moved ${ago}` : ""} · ${row.id.slice(0, 8)}`;
  });
  return [
    head,
    ...lines,
    "Restore one with /sessions --restore <number or id>.",
  ].join("\n");
}

/**
 * The chat `target` names: a number from the supplied displayed list, the
 * whole id, or a start of it that only one chat in Trash has.
 */
export function resolveTrashTarget(
  rows: readonly TrashedSessionSummary[],
  target: string,
): TrashedSessionSummary | { error: string } {
  if (/^\d+$/.test(target)) {
    const n = Number.parseInt(target, 10);
    const row = rows[n - 1];
    if (row) return row;
    return { error: rows.length === 0 ? "Trash is empty." : `There is no chat ${target} in Trash; /sessions --deleted lists ${rows.length}.` };
  }
  const exact = rows.find((row) => row.id === target);
  if (exact) return exact;
  const matches = rows.filter((row) => row.id.startsWith(target));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) return { error: `More than one chat in Trash starts with ${target}; give more of the id.` };
  return { error: `No chat in Trash matches ${target}; /sessions --deleted lists them.` };
}

/** Run one request against the store: the chat text, and the id brought back, if any. */
export async function runSessionsTrash(
  store: TrashStore,
  request: SessionsTrashRequest,
  now: number = Date.now(),
  context: SessionsTrashContext,
): Promise<{ text: string; restoredId?: string; listing?: readonly TrashedSessionSummary[] }> {
  const unavailable = { text: "That chat is no longer available in Trash. Run /sessions --deleted again." };
  if (!context?.turnController || context.stillActive?.() === false) return unavailable;
  const scope = context.workingDir === undefined ? {} : { workingDir: context.workingDir };
  const numbered = request.verb === "restore" && /^\d+$/.test(request.target);
  let rows: readonly TrashedSessionSummary[];
  if (numbered) {
    if (context.listing === undefined) {
      return { text: "No numbered Trash list is available for this chat. Run /sessions --deleted first, or use a chat id." };
    }
    rows = context.listing;
  } else {
    try { rows = store.listTrashed(scope); }
    catch { return { text: "Could not read Trash just now. Try again in a moment." }; }
  }
  if (request.verb === "list") return { text: formatTrashList(rows, now), listing: rows };
  let found: TrashedSessionSummary | { error: string };
  if (/^\d+$/.test(request.target)) found = resolveTrashTarget(rows, request.target);
  else {
    // Keep an already-read exact snapshot. Prefix uniqueness must be checked
    // over the whole eligible set, not just the first 200 displayed rows.
    const exact = rows.find(row => row.id === request.target)
      ?? store.listTrashed({ ...scope, limit: 1, exactId: request.target })[0];
    found = exact ?? resolveTrashTarget(store.listTrashed({ ...scope, limit: 2, idPrefix: request.target }), request.target);
  }
  if ("error" in found) return { text: found.error };
  const selected = found;
  if (context.workingDir !== undefined && selected.workingDir !== context.workingDir) return unavailable;
  const busy = { text: "That chat has a turn in progress. Stop it and try again." };
  if (context.turnController.isBusy(selected.id) || store.liveTurnElsewhere(selected.id)) return busy;
  try {
    return await context.turnController.enqueue({ sessionId: selected.id, origin: "tui", run: async () => {
      if (context.stillActive?.() === false) return unavailable;
      const saved = store.restoreSessionFromTrash(selected, now);
      if (saved === null) return unavailable;
      return { text: `Restored ${trashedChatName(selected)}. It is back in your chats.`, restoredId: selected.id };
    } });
  } catch (error) {
    return error instanceof SessionTurnInProgressError ? busy
      : { text: "Could not restore that chat. Try again in a moment." };
  }
}

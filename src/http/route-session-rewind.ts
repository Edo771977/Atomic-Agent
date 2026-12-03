import type { ServerResponse } from "node:http";

import { planFork, questionRowIndex, type ForkRefusal } from "../session/session-fork.js";
import { listRewindPoints, type RewindRefusal } from "../session/session-rewind.js";
import type { SessionState } from "../session/session-state.js";
import { applySessionRewind, previewSessionRewind, sessionRewindDeps, type RewindOutcome } from "../runtime/session-rewind-service.js";
import { canReadSession, serveWithheld } from "./serve-egress.js";
import { openaiError } from "./openai-errors.js";
import { readJsonBody, sendError, sendJson, type HandlerContext, type HttpHandler } from "./request-context.js";

/**
 * Taking a chat back to one of its questions with its files, and forking
 * it from one (ATO-1056, ATO-1058):
 *
 *  - `GET  /api/sessions/{id}/rewind-points` — the questions it can go back to.
 *  - `POST /api/sessions/{id}/rewind/preview` — what a rollback would do.
 *  - `POST /api/sessions/{id}/rewind` — do it: files first, then the chat.
 *  - `POST /api/sessions/{id}/fork` — a new chat with the history through that question's answer.
 *
 * A question is named the way `rollback-last-turn` names one: `priorQuestions`
 * (how many questions come before it, steers not counted) and `expectText`.
 * A different stored question refuses (`409 point_mismatch`) and changes
 * nothing. Editing a sent message is a rollback to it followed by a normal
 * send of the new text; it needs no route of its own.
 *
 * Only changes made by the agent's own file tools are put back
 * (`fs-checkpoint-store.ts`); the preview lists the shell commands, git
 * commands, archive extractions and Fusion runs whose changes stay.
 */

/**
 * `restore_failed` (issue #77): a file could not be put back. The chat is
 * not cut and the saved copies stay, so the same rollback can be sent
 * again; files already back match their copy and are not planned again.
 * A failure that repeats (a folder replaced by a file, a file an editor
 * holds open) is not told apart from a transient one: `acceptFailed: true`
 * rolls back anyway, leaving the files that failed as they are.
 */
type Refusal = RewindRefusal | ForkRefusal | "restore_failed" | "plan_changed" | "version_not_keepable";

const REFUSAL_MESSAGES: Record<Refusal, string> = {
  version_not_keepable: "only a bounded, plain last question and answer can be retained during a conversation-only edit",
  nothing_to_rewind: "this chat has no question to go back to",
  turn_in_progress: "this chat has a turn in progress; try again when it finishes",
  point_compacted: "that message is inside the part of the chat already compacted into a summary",
  incognito: "an incognito chat cannot be forked: it leaves nothing behind, a copy included",
  point_mismatch: "the chat's question at that position is not the one given (priorQuestions, expectText), so nothing was changed",
  plan_changed:
    "the files or the messages changed since the preview (an edit, another turn that changed more files or added messages), so the rollback would not do what the preview showed; nothing was changed. Check the preview again",
  restore_failed:
    "some files could not be put back (see failed); the chat was not cut and the saved copies were kept. Try the rollback again, or send acceptFailed: true to roll back without the files that failed: they stay as they are now and lose their saved copies",
};

interface Point {
  session: SessionState;
  turnIndex: number;
  /** Questions before it, steers not counted (what the body said). */
  priorQuestions: number;
  text: string;
  at: number;
  body: { conversation?: unknown; files?: unknown; keepBranch?: unknown; acceptFailed?: unknown; skip?: unknown; expectPlanHash?: unknown; expectTranscriptRev?: unknown };
}

export function createListRewindPointsHandler(): HttpHandler {
  return async (_req, res, ctx) => {
    const id = ctx.params.id ?? "";
    const session = ctx.runtime.sessionStore.load(id);
    if (!session) return notFound(res, id);
    sendJson(res, 200, {
      id,
      points: listRewindPoints(session).map((point) => ({
        turnIndex: point.turnIndex,
        priorQuestions: point.ordinal - 1,
        text: point.text,
        at: point.at,
      })),
    });
  };
}

/** `preview: true` answers what a rollback would do; `false` does it. */
export function createRewindHandler(preview: boolean): HttpHandler {
  return async (req, res, ctx) => {
    const point = await readPoint(req, res, ctx);
    if (point === null) return;
    const { session, turnIndex, text } = point;
    const restoreConversation = point.body.conversation !== false;
    const restoreFiles = point.body.files !== false;
    if (!restoreConversation && !restoreFiles) {
      sendError(res, 400, openaiError("files and conversation cannot both be false", "invalid_request_error", "conversation"));
      return;
    }
    const keepBranch = point.body.keepBranch;
    if (keepBranch !== undefined && typeof keepBranch !== "boolean") {
      sendError(res, 400, openaiError("keepBranch must be a boolean", "invalid_request_error", "keepBranch"));
      return;
    }
    if (keepBranch === true && (restoreFiles || !restoreConversation ||
      ctx.runtime.sessionStore.listReplyVersions(session.id, chat => canReadSession(ctx, chat) && !serveWithheld(ctx, chat)() && ctx.stillAuthorized?.() !== false) === null)) {
      return refuse(res, "version_not_keepable");
    }
    const acceptFailed = point.body.acceptFailed;
    if (!preview && acceptFailed !== undefined && typeof acceptFailed !== "boolean") {
      sendError(res, 400, openaiError("acceptFailed must be a boolean", "invalid_request_error", "acceptFailed"));
      return;
    }
    // Issue #80: files the person chose to leave as they are; never read, written or deleted.
    // The preview applies and validates it the same way, so it shows what that rollback would do.
    const skip = point.body.skip ?? [];
    if (!isSkipList(skip)) {
      sendError(res, 400, openaiError(`skip must be an array of at most ${MAX_SKIP} non-empty paths`, "invalid_request_error", "skip"));
      return;
    }
    // Issue #83: the preview's planHash, so a rollback confirmed later
    // refuses if what it would do changed in between.
    const expectPlanHash = point.body.expectPlanHash;
    if (!preview && expectPlanHash !== undefined && !(typeof expectPlanHash === "string" && expectPlanHash.length > 0 && expectPlanHash.length <= 200)) {
      sendError(res, 400, openaiError("expectPlanHash must be a non-empty string of at most 200 characters", "invalid_request_error", "expectPlanHash"));
      return;
    }
    // Issue #87: the transcript the preview showed, so a conversation-only
    // rollback (files: false) can be bound to it too.
    const expectTranscriptRev = point.body.expectTranscriptRev;
    if (!preview && expectTranscriptRev !== undefined && !(typeof expectTranscriptRev === "string" && expectTranscriptRev.length > 0 && expectTranscriptRev.length <= 200)) {
      sendError(res, 400, openaiError("expectTranscriptRev must be a non-empty string of at most 200 characters", "invalid_request_error", "expectTranscriptRev"));
      return;
    }
    const deps = sessionRewindDeps(ctx.runtime, "http");
    // Ingress keeps its existing scope and private/unknown ordering. Recheck
    // visibility and revocation when the service reloads under the turn lock.
    deps.canAccess = (chat) => canReadSession(ctx, chat) && !serveWithheld(ctx, chat)() && ctx.stillAuthorized?.() !== false;
    const options = { skip, keepBranch: keepBranch === true, acceptFailed: acceptFailed === true,
      ...(typeof expectPlanHash === "string" ? { expectPlanHash } : {}),
      ...(typeof expectTranscriptRev === "string" ? { expectTranscriptRev } : {}),
    };
    const outcome = preview
      ? await previewSessionRewind(deps, session, turnIndex, text, options)
      : await applySessionRewind(deps, session, turnIndex, restoreConversation ? (restoreFiles ? "all" : "conversation") : "files", text, options);
    if (!outcome.ok) {
      if (outcome.code === "session_not_found") return notFound(res, session.id);
      if (outcome.code === "skip_unknown") {
        sendJson(res, 400, { ...openaiError(
          `skip names files with no saved copy since that question: ${outcome.unknownSkip!.join(", ")}`,
          "invalid_request_error", "skip", "skip_unknown"), unknownSkip: outcome.unknownSkip });
        return;
      }
      if (outcome.value === undefined) return refuse(res, outcome.code);
      const { state: _state, text: _text, ...done } = outcome.value;
      sendJson(res, 409, { ...openaiError(outcome.code === "restore_failed" ? REFUSAL_MESSAGES[outcome.code]
        : `${REFUSAL_MESSAGES[outcome.code]} (the chat was not cut, but files were already put back: see restored and deleted)`,
        "invalid_request_error", null, outcome.code), partial: true, ...done });
      return;
    }
    if (preview) { sendJson(res, 200, { id: session.id, ...outcome.value }); return; }
    const { state: _state, ...done } = outcome.value as RewindOutcome;
    sendJson(res, 200, { id: session.id, ...done, ...(!restoreConversation && done.failed.length > 0 ? { partial: true } : {}) });
  };
}

const MAX_SKIP = 1000;

function isSkipList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= MAX_SKIP && value.every((path) => typeof path === "string" && path.length > 0);
}

export function createForkSessionHandler(): HttpHandler {
  return async (req, res, ctx) => {
    const point = await readPoint(req, res, ctx);
    if (point === null) return;
    const plan = planFork(point.session, {
      priorQuestions: point.priorQuestions,
      expectText: point.text,
    });
    if (!plan.ok) return refuse(res, plan.code);
    ctx.runtime.sessionStore.save(plan.state);
    sendJson(res, 200, { id: plan.state.id, title: plan.title, sourceId: point.session.id });
  };
}

/**
 * The session and the question the body names, or null once an error
 * was sent. Refuses while a turn runs on the chat (this process's, or
 * one another process on the state dir marked).
 */
async function readPoint(
  req: Parameters<HttpHandler>[0],
  res: ServerResponse,
  ctx: HandlerContext,
): Promise<Point | null> {
  const id = ctx.params.id ?? "";
  let body: { priorQuestions?: unknown; expectText?: unknown; conversation?: unknown; files?: unknown; keepBranch?: unknown; acceptFailed?: unknown; skip?: unknown; expectPlanHash?: unknown; expectTranscriptRev?: unknown } | null;
  try {
    body = (await readJsonBody<unknown>(req)) as typeof body;
  } catch (err) {
    sendError(res, 400, openaiError(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`));
    return null;
  }
  const prior = body?.priorQuestions;
  if (typeof prior !== "number" || !Number.isInteger(prior) || prior < 0) {
    sendError(res, 400, openaiError("priorQuestions must be a non-negative integer", "invalid_request_error", "priorQuestions"));
    return null;
  }
  const expectText = body?.expectText;
  if (typeof expectText !== "string") {
    sendError(res, 400, openaiError("expectText must be a string", "invalid_request_error", "expectText"));
    return null;
  }
  const session = ctx.runtime.sessionStore.load(id);
  if (!session) {
    notFound(res, id);
    return null;
  }
  if (ctx.runtime.turnController.isBusy(id)) {
    refuse(res, "turn_in_progress");
    return null;
  }
  const turnIndex = questionRowIndex(session, prior);
  const row = turnIndex < 0 ? undefined : session.turns[turnIndex];
  if (row === undefined || row.kind !== "user" || row.text.trim() !== expectText.trim()) {
    refuse(res, "point_mismatch");
    return null;
  }
  return { session, turnIndex, priorQuestions: prior, text: row.text, at: row.at, body: body ?? {} };
}

function refuse(res: ServerResponse, code: Refusal): void {
  sendError(res, 409, openaiError(REFUSAL_MESSAGES[code], "invalid_request_error", null, code));
}

function notFound(res: ServerResponse, id: string): void {
  sendError(res, 404, openaiError(`session not found: ${id}`, "invalid_request_error", null, "session_not_found"));
}

import { SessionTurnInProgressError } from "../session/session-store.js";
import { readSessionTrashed } from "../session/session-trashed.js";
import { openaiError } from "./openai-errors.js";
import { serveWithheld, SERVE_RESTRICTED_CODE, SERVE_RESTRICTED_NOTICE } from "./serve-egress.js";
import {
  readJsonBody,
  sendError,
  sendJson,
  type HttpHandler,
} from "./request-context.js";

/**
 * `POST /api/sessions/{id}/trashed`: move a chat to the desktop's Trash or
 * out of it (ATO-2332): `{ trashed: true | false }`.
 *
 * The flag is `metadata.trashed` on the stored session (`session-trashed.ts`).
 * While it is set, `memory.sessions.search` and its hit read leave the chat
 * out, as they would a deleted one. Desktop retention is separate from this route.
 * `trashed` must be a boolean (`400` otherwise); `404` for
 * a session that is not stored. `updatedAt` is not touched.
 */
export function createSetSessionTrashedHandler(): HttpHandler {
  return async (req, res, ctx) => {
    const id = ctx.params.id;
    if (!id) {
      sendError(res, 400, openaiError("session id is required"));
      return;
    }
    const notFound = (): void => sendError(res, 404, openaiError("session not found"));
    if (!ctx.runtime.sessionStore.isSessionTrashVisible(id)) return notFound();
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody<Record<string, unknown>>(req);
    } catch (err) {
      sendError(
        res,
        400,
        openaiError(err instanceof Error ? err.message : "invalid body"),
      );
      return;
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      sendError(res, 400, openaiError("body must be a JSON object"));
      return;
    }
    if (typeof body.trashed !== "boolean") {
      sendError(res, 400, openaiError("trashed must be true or false"));
      return;
    }
    if (ctx.runtime.turnController.isBusy(id) || ctx.runtime.sessionStore.liveTurnElsewhere(id)) {
      sendError(res, 409, openaiError("this chat has a turn in progress", "invalid_request_error", null, "turn_in_progress"));
      return;
    }
    await ctx.runtime.turnController.enqueue({ sessionId: id, origin: "http", run: async () => {
      if (ctx.stillAuthorized?.() === false) {
        sendError(res, 403, openaiError("authorization expired", "permission_error"));
        return;
      }
      if (!ctx.runtime.sessionStore.isSessionTrashVisible(id)) return notFound();
      if (serveWithheld(ctx, id)()) {
        sendError(res, 403, openaiError(SERVE_RESTRICTED_NOTICE, "permission_error", null, SERVE_RESTRICTED_CODE));
        return;
      }
      if (ctx.runtime.sessionStore.liveTurnElsewhere(id)) {
        sendError(res, 409, openaiError("this chat has a turn in progress", "invalid_request_error", null, "turn_in_progress"));
        return;
      }
      try {
        const saved = ctx.runtime.sessionStore.setSessionTrashed(id, body.trashed as boolean);
        if (saved === null) return notFound();
        sendJson(res, 200, { id, trashed: readSessionTrashed(saved.metadata) });
      } catch (error) {
        if (!(error instanceof SessionTurnInProgressError)) throw error;
        sendError(res, 409, openaiError(error.message, "invalid_request_error", null, "turn_in_progress"));
      }
    } });
  };
}

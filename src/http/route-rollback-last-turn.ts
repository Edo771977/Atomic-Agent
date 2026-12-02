import { replyRevision } from "../session/reply-version-store.js";
import { lockedReplyEdit, missingReplySession, replyAccessible } from "./route-reply-versions.js";
import type { LastTurnRollbackOptions } from "../session/session-truncate.js";
import { openaiError } from "./openai-errors.js";
import { readJsonBody, sendError, sendJson, type HttpHandler } from "./request-context.js";

/** Plain words for each refusal; `code` is what a client branches on. */
const REFUSAL_MESSAGES: Record<string, string> = {
  nothing_to_undo: "this chat has no question to take back",
  turn_in_progress: "this chat has a turn in progress; try again when it finishes",
  turn_has_tools: "the last turn ran tools, so it cannot be taken back; send the question again instead",
  turn_steered: "a message was added to the last turn while it ran, so it cannot be taken back",
  turn_compacted: "the last turn is already part of a compacted summary, so it cannot be taken back",
  turn_stopped: "the last turn was stopped, and a stop can cut a tool call short without a trace, so it cannot be taken back; send the question again instead",
  turn_unrecognized: "the last turn is not a single question and answer, so it cannot be taken back",
  turn_mismatch: "the chat's last question is not the one given (expectText, expectPriorQuestions, expectUnanswered), so nothing was taken back",
};

/**
 * `POST /api/sessions/{id}/rollback-last-turn` (ATO-1298): remove the
 * chat's last question and its answer so a client can ask it again
 * without the model reading the old answer. Body `{}` or
 * `{ expectText?, expectPriorQuestions?, expectUnanswered? }`: the
 * question the client means, by its text, by how many questions come
 * before it (steers not counted) and, with `expectUnanswered: true`, by
 * the client having seen no answer to it (ATO-1420: a stored reply then
 * means a different question, however the count lines up). When the
 * stored last question differs in any, `409 turn_mismatch` and nothing
 * is removed.
 *
 * Only removes. The answer is `200 { id, text }` with the question's
 * text; the client sends it again through `/v1/chat/completions` like
 * any message, so a retry runs exactly the path a first try does.
 *
 * `404 session_not_found` for an unknown chat (an agent without this
 * route answers 404 with no code, which is how a client tells the two
 * apart). `409` with a `code` when the turn cannot be taken back:
 * `turn_in_progress`, `turn_has_tools`, `turn_steered`,
 * `turn_compacted`, `turn_stopped`, `nothing_to_undo`, `turn_unrecognized`,
 * `turn_mismatch` (see
 * `planLastTurnRollback`). A refusal leaves the chat as it was.
 */
export function createRollbackLastTurnHandler(): HttpHandler {
  return async (req, res, ctx) => {
    const id = ctx.params.id ?? "";
    const session = ctx.runtime.sessionStore.load(id);
    if (!session || !replyAccessible(ctx, session)) return missingReplySession(res);
    const revision = replyRevision(session);
    const options: LastTurnRollbackOptions = {};
    try {
      const body = (await readJsonBody<unknown>(req)) as
        | { expectText?: unknown; expectPriorQuestions?: unknown; expectUnanswered?: unknown }
        | null;
      const text = body?.expectText;
      if (text !== undefined && typeof text !== "string") {
        sendError(res, 400, openaiError("expectText must be a string", "invalid_request_error", "expectText"));
        return;
      }
      if (text !== undefined) options.expectText = text;
      const prior = body?.expectPriorQuestions;
      if (prior !== undefined && (typeof prior !== "number" || !Number.isInteger(prior) || prior < 0)) {
        sendError(res, 400, openaiError("expectPriorQuestions must be a non-negative integer", "invalid_request_error", "expectPriorQuestions"));
        return;
      }
      if (prior !== undefined) options.expectPriorQuestions = prior;
      const unanswered = body?.expectUnanswered;
      if (unanswered !== undefined && typeof unanswered !== "boolean") {
        sendError(res, 400, openaiError("expectUnanswered must be a boolean", "invalid_request_error", "expectUnanswered"));
        return;
      }
      if (unanswered !== undefined) options.expectUnanswered = unanswered;
    } catch (err) {
      sendError(res, 400, openaiError(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`));
      return;
    }
    const plan = await lockedReplyEdit(ctx, id, { kind: "rollback", options, revision });
    if (!plan.ok) {
      if (plan.code === "unavailable") return missingReplySession(res);
      sendError(res, 409, openaiError(REFUSAL_MESSAGES[plan.code] ?? plan.code, "invalid_request_error", null, plan.code));
      return;
    }
    sendJson(res, 200, { id, text: plan.text });
  };
}

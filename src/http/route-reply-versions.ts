import { maskChatExportText } from "../session/chat-export.js";
import type { ServerResponse } from "node:http";
import { releasePrivacyVault } from "../privacy/index.js";
import type { ReplyEdit, ReplyEditResult } from "../session/reply-version-store.js";
import type { SessionState } from "../session/session-state.js";
import { canReadSession, serveWithheld } from "./serve-egress.js";
import { openaiError } from "./openai-errors.js";
import { readJsonBody, sendError, sendJson, type HandlerContext, type HttpHandler } from "./request-context.js";

export function replyAccessible(ctx: HandlerContext, state: SessionState): boolean {
  return canReadSession(ctx, state) && !serveWithheld(ctx, state)() && ctx.stillAuthorized?.() !== false;
}

export function missingReplySession(res: ServerResponse): void {
  sendError(res, 404, openaiError("session not found", "invalid_request_error", null, "session_not_found"));
}

export async function lockedReplyEdit(ctx: HandlerContext, id: string, edit: ReplyEdit): Promise<ReplyEditResult> {
  const { turnController, sessionStore } = ctx.runtime;
  if (turnController.hasPendingTurn(id) || turnController.isBusy(id)) return { ok: false, code: "turn_in_progress" };
  return turnController.enqueue({ sessionId: id, origin: "http", run: async () => {
    const result = sessionStore.editReplyVersions(id, state => replyAccessible(ctx, state), edit);
    if (result.ok) {
      ctx.runtime.cancelSessionCompaction(id);
      releasePrivacyVault(id);
    }
    return result;
  } });
}

/** Mask complete fields before projecting a bounded UTF-8 preview. */
function previewField(value: string) {
  const masked = maskChatExportText(value);
  const bytes = Buffer.from(masked);
  return bytes.length <= 4096 ? { text: masked, truncated: false }
    : { text: new TextDecoder().decode(bytes.subarray(0, 4096), { stream: true }), truncated: true };
}

export function createReplyVersionsHandler(operation: "list" | "restore"): HttpHandler {
  return async (req, res, ctx) => {
    const id = ctx.params.id ?? "";
    const listed = ctx.runtime.sessionStore.listReplyVersions(id, state => replyAccessible(ctx, state));
    if (!listed) return missingReplySession(res);
    if (operation === "list") {
      const versions = listed.versions.map(row => {
        const prompt = previewField(row.prompt);
        const answer = previewField(row.answer);
        return { ref: row.ref, prompt: prompt.text, answer: answer.text, truncated: prompt.truncated || answer.truncated,
          askedAt: row.askedAt, answeredAt: row.answeredAt, keptAt: row.keptAt };
      });
      sendJson(res, 200, { id, revision: listed.revision, versions });
      return;
    }
    let body: { ref?: unknown; revision?: unknown } | null;
    try { body = await readJsonBody(req); } catch {
      sendError(res, 400, openaiError("Invalid JSON", "invalid_request_error"));
      return;
    }
    if (!body || typeof body.ref !== "string" || !/^[0-9a-f-]{36}$/.test(body.ref)
      || typeof body.revision !== "string" || !/^[0-9a-f]{64}$/.test(body.revision)) {
      sendError(res, 400, openaiError("Expected a version ref and transcript revision", "invalid_request_error"));
      return;
    }
    const result = await lockedReplyEdit(ctx, id, { kind: "restore", revision: body.revision, ref: body.ref });
    if (!result.ok) {
      if (result.code === "unavailable") return missingReplySession(res);
      sendError(res, 409, openaiError("The version can no longer be selected", "invalid_request_error", null, result.code));
      return;
    }
    sendJson(res, 200, { id, restored: true });
  };
}

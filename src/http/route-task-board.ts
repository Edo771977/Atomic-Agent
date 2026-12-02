import { openaiError } from "./openai-errors.js";
import { readJsonBody, sendError, sendJson, type HandlerContext, type HttpHandler } from "./request-context.js";
import { recordToJson } from "./route-tasks.js";
import { serveWithheldRecord, taskUnavailableToCaller } from "./serve-egress.js";
import {
  BOARD_CARD_LIMIT,
  BOARD_LANES,
  BoardCapacityError,
  BoardDependencyError,
  BoardValidationError,
  groupCardsByLane,
  validateBoardPatch,
  validateBoardComment,
  type BoardCard,
  type TaskRecord,
} from "../tasks/index.js";

const BOARD_COMMENT_READ_LIMIT = 50;
const BOARD_PATCH_FIELDS: ReadonlySet<string> = new Set(["lane", "note", "assignee", "dependsOn"]);

function owner(ctx: HandlerContext): boolean {
  return typeof ctx.apiKey === "string" && ctx.caller?.role === "owner" && !ctx.caller.launch;
}

function mayAccessCard(ctx: HandlerContext): boolean {
  if (owner(ctx)) return true;
  if (typeof ctx.apiKey !== "string" || ctx.caller?.role !== "admin" || ctx.caller.launch) return false;
  try { return ctx.stillAuthorized?.() === true; } catch { return false; }
}

function mayExpose(ctx: HandlerContext, task: TaskRecord): boolean {
  if (ctx.networkServe === true && ctx.runtime.serveRefusal === undefined) return false;
  return !taskUnavailableToCaller(ctx, task) && !serveWithheldRecord(ctx, task.sessionId);
}

const noScope = () => openaiError("This task board action requires an authorized token", "permission_error", null, "insufficient_scope");
const notFound = () => openaiError("task board card not found");

/** Owner-only bounded board window; lane counts describe the returned cards. */
export function createTaskBoardHandler(): HttpHandler {
  return async (req, res, ctx) => {
    if (!owner(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    if (!ctx.runtime.config.tasks.enabled) {
      sendError(res, 404, openaiError("tasks subsystem disabled"));
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const limitParam = url.searchParams.get("limit");
    let limit = 50;
    if (limitParam !== null) {
      if (!/^[0-9]+$/.test(limitParam) || !Number.isSafeInteger(Number(limitParam)) || Number(limitParam) < 1) {
        sendError(res, 400, openaiError("limit must be a positive integer"));
        return;
      }
      limit = Math.min(Number(limitParam), BOARD_CARD_LIMIT);
    }
    const store = ctx.runtime.taskStore;
    const cards = store.boardCards({ limit }, task => mayExpose(ctx, task));
    const grouped = groupCardsByLane(cards);
    sendJson(res, 200, {
      lanes: [...BOARD_LANES],
      cards: cards.map(cardToJson),
      counts: Object.fromEntries(BOARD_LANES.map(lane => [lane, grouped[lane].length])),
      available: store.boardUnavailable === null,
    });
  };
}

/** An operator-requested thread for one authorized card. */
export function createTaskBoardCommentsHandler(): HttpHandler {
  return async (req, res, ctx) => {
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    if (!ctx.runtime.config.tasks.enabled) {
      sendError(res, 404, openaiError("tasks subsystem disabled"));
      return;
    }
    const id = ctx.params.id;
    if (!id) {
      sendError(res, 400, openaiError("task id is required"));
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const limitParam = url.searchParams.get("limit");
    const requested = limitParam === null ? BOARD_COMMENT_READ_LIMIT : Number(limitParam);
    if ((limitParam !== null && !/^[0-9]+$/.test(limitParam)) ||
        !Number.isSafeInteger(requested) || requested < 1) {
      sendError(res, 400, openaiError("limit must be a positive integer"));
      return;
    }
    const allows = (task: TaskRecord) => !res.destroyed && mayAccessCard(ctx) && mayExpose(ctx, task);
    const comments = ctx.runtime.taskStore.listBoardComments(id, allows, Math.min(requested, BOARD_COMMENT_READ_LIMIT));
    if (res.destroyed) return;
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    if (comments === null) {
      sendError(res, 404, notFound());
      return;
    }
    sendJson(res, 200, { comments }, { "cache-control": "no-store" });
  };
}

/** The caller supplies plain text; the host supplies the author and comment kind. */
export function createAppendTaskBoardCommentHandler(): HttpHandler {
  return async (req, res, ctx) => {
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    const id = ctx.params.id;
    if (!ctx.runtime.config.tasks.enabled || !id) {
      sendError(res, 404, notFound());
      return;
    }
    const allows = (task: TaskRecord) => !res.destroyed && mayAccessCard(ctx) && mayExpose(ctx, task);
    const store = ctx.runtime.taskStore;
    const expected = store.boardTarget(id, allows);
    if (!expected) {
      sendError(res, 404, notFound());
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody<Record<string, unknown>>(req);
    } catch {
      sendError(res, 400, openaiError("invalid task board comment body"));
      return;
    }
    if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !Object.hasOwn(body, "text")) {
      sendError(res, 400, openaiError("body must contain only text"));
      return;
    }
    const text = validateBoardComment(body.text);
    if ("error" in text) {
      sendError(res, 400, openaiError(text.error, "invalid_request_error", "text"));
      return;
    }
    if (res.destroyed) return;
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    try {
      const comment = store.appendBoardComment(expected, text.text, allows);
      if (!comment) {
        sendError(res, 404, notFound());
        return;
      }
      sendJson(res, 201, comment, { "cache-control": "no-store" });
    } catch {
      sendError(res, 503, openaiError("task board comments unavailable"));
    }
  };
}

/** Read the scoped policy for one card, without presenting it in the model catalog. */
export function createTaskBoardDependenciesHandler(): HttpHandler {
  return async (_req, res, ctx) => {
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    const id = ctx.params.id;
    if (!ctx.runtime.config.tasks.enabled || !id) {
      sendError(res, 404, notFound());
      return;
    }
    const allows = (task: TaskRecord) => !res.destroyed && mayAccessCard(ctx) && mayExpose(ctx, task);
    const plan = ctx.runtime.taskStore.boardDependencies(id, allows);
    if (res.destroyed) return;
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    if (plan === null) {
      sendError(res, 404, notFound());
      return;
    }
    sendJson(res, 200, plan, { "cache-control": "no-store" });
  };
}

/** A lane, plain-text note or display assignee update. The queue stays untouched. */
export function createUpdateTaskBoardCardHandler(): HttpHandler {
  return async (req, res, ctx) => {
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    if (!ctx.runtime.config.tasks.enabled) {
      sendError(res, 404, openaiError("tasks subsystem disabled"));
      return;
    }
    const id = ctx.params.id;
    if (!id) {
      sendError(res, 400, openaiError("task id is required"));
      return;
    }
    const store = ctx.runtime.taskStore;
    const allows = (task: TaskRecord): boolean => !res.destroyed && mayAccessCard(ctx) && mayExpose(ctx, task);
    const expected = store.boardTarget(id, allows);
    if (expected === null) {
      sendError(res, 404, notFound());
      return;
    }
    if (store.boardUnavailable !== null) {
      sendError(res, 503, openaiError("task board unavailable"));
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody<Record<string, unknown>>(req);
    } catch {
      sendError(res, 400, openaiError("invalid task board body"));
      return;
    }
    if (body === null || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(key => !BOARD_PATCH_FIELDS.has(key))) {
      sendError(res, 400, openaiError("body must contain only lane, note, assignee or dependsOn"));
      return;
    }
    if (res.destroyed) return;
    if (!mayAccessCard(ctx)) {
      sendError(res, 403, noScope());
      return;
    }
    try {
      const patch = validateBoardPatch(body);
      const card = store.updateBoardCard(id, patch, Date.now(), {
        expected, allows, ...(Object.hasOwn(body, "dependsOn") ? { dependencies: { value: body.dependsOn } } : {}),
      });
      if (card === null) {
        sendError(res, 404, notFound());
        return;
      }
      sendJson(res, 200, cardToJson(card));
    } catch (err) {
      if (err instanceof BoardValidationError) {
        sendError(res, 400, openaiError(err.message, "invalid_request_error", err.field));
        return;
      }
      if (err instanceof BoardDependencyError) {
        sendError(res, 400, openaiError(err.message, "invalid_request_error", "dependsOn"));
        return;
      }
      if (err instanceof BoardCapacityError) {
        sendError(res, 409, openaiError(err.message));
        return;
      }
      throw err;
    }
  };
}

function cardToJson(card: BoardCard): Record<string, unknown> {
  return {
    task: recordToJson(card.task),
    lane: card.lane,
    laneSource: card.laneSource,
    note: card.note,
    assignee: card.assignee,
    boardUpdatedAt: card.boardUpdatedAt,
  };
}

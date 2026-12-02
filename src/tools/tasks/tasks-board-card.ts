import { compressToolResult } from "../../compressor/result-compressor.js";
import {
  currentTaskBoardAttempt,
  validateBoardComment,
  type BoardCommentKind,
  type BoardLane,
  type TaskStore,
} from "../../tasks/index.js";
import type { ToolDefinition } from "../tool-registry.js";
import {
  TASKS_BLOCK_TOOL,
  TASKS_COMMENT_TOOL,
  TASKS_REQUEST_REVIEW_TOOL,
} from "./board-card-visibility.js";

/** These actions mutate only the card bound to the current host task attempt. */
export interface BoardCardToolOptions {
  taskStore: TaskStore;
}

export { TASKS_BLOCK_TOOL, TASKS_COMMENT_TOOL, TASKS_REQUEST_REVIEW_TOOL };

interface CardAction {
  tool: string;
  description: string;
  /** The argument carrying the comment text. */
  textArg: "note" | "reason" | "text";
  textRequired: boolean;
  /** The lane the card moves to, or `null` to leave it. */
  lane: BoardLane | null;
  kind: BoardCommentKind;
  done: (taskId: string) => string;
}

const ACTIONS: Record<string, CardAction> = {
  [TASKS_REQUEST_REVIEW_TOOL]: {
    tool: TASKS_REQUEST_REVIEW_TOOL,
    description:
      "Move the task you are running to Review on the task board, for a person to check. Args: { note? }.",
    textArg: "note",
    textRequired: false,
    lane: "review",
    kind: "review",
    done: (id) => `card ${id} moved to review`,
  },
  [TASKS_BLOCK_TOOL]: {
    tool: TASKS_BLOCK_TOOL,
    description:
      "Mark the task you are running as blocked on the task board, with the reason. If this run leaves a retry or future firing, it will wait for Run now or Resume. Args: { reason }.",
    textArg: "reason",
    textRequired: true,
    lane: "blocked",
    kind: "block",
    done: (id) => `card ${id} moved to blocked`,
  },
  [TASKS_COMMENT_TOOL]: {
    tool: TASKS_COMMENT_TOOL,
    description: "Add a comment to the task you are running, on its task board card. Args: { text }.",
    textArg: "text",
    textRequired: true,
    lane: null,
    kind: "comment",
    done: (id) => `comment added to card ${id}`,
  },
};

/** The three tools, in catalog order. */
export function buildBoardCardTools(options: BoardCardToolOptions): ToolDefinition[] {
  return [TASKS_REQUEST_REVIEW_TOOL, TASKS_BLOCK_TOOL, TASKS_COMMENT_TOOL].map((name) =>
    buildBoardCardTool(ACTIONS[name]!, options),
  );
}

function buildBoardCardTool(action: CardAction, options: BoardCardToolOptions): ToolDefinition {
  const fail = (output: string, details: Record<string, unknown>) =>
    compressToolResult({ tool: action.tool, status: "error", output, details });
  return {
    name: action.tool,
    description: action.description,
    readonly: false,
    async run(rawArgs, ctx) {
      const attempt = currentTaskBoardAttempt(ctx.sessionId, ctx.sessionBirthId);
      if (!attempt || ctx.incognito || ctx.signal.aborted ||
          (ctx.toolRole !== undefined && ctx.toolRole !== "full")) {
        return fail("this turn is not an active task board attempt", { notRunningTask: true });
      }
      if (Object.keys(rawArgs).some(key => key !== action.textArg)) {
        return fail("unexpected task board argument", { field: action.textArg });
      }
      const raw = rawArgs[action.textArg];
      let text: string | null = null;
      if (raw !== undefined || action.textRequired) {
        const checked = validateBoardComment(raw);
        if ("error" in checked) {
          return fail(`validation: ${action.textArg} ${checked.error.replace(/^text /, "")}`, {
            field: action.textArg,
          });
        }
        text = checked.text;
      }
      const comment = options.taskStore.applyBoardAction(attempt, {
        kind: action.kind, text: text ?? "Ready for review.",
      });
      if (!comment) {
        return fail("the task board action could not be recorded", { boardUnavailable: true });
      }
      return compressToolResult({
        tool: action.tool,
        status: "ok",
        output: action.done(comment.taskId),
        details: {
          taskId: comment.taskId,
          ...(action.lane !== null ? { lane: action.lane } : {}),
          commentId: comment.id,
        },
      });
    },
  };
}

import { createToolExecution, runInToolExecution } from "../approval/tool-execution-context.js";
import type { ApprovalGate } from "../approval/approval-gate.js";
import type { ToolDefinition } from "./tool-registry.js";

export function withToolRuntimeBoundary(tool: ToolDefinition, approvals: ApprovalGate, stateDir?: string): ToolDefinition {
  return { ...tool, run(args, ctx) {
    return runInToolExecution(createToolExecution({ approvals, sessionId: ctx.sessionId, tool: tool.name,
      workdir: ctx.workingDir, signal: ctx.signal, ...(stateDir === undefined ? {} : { stateDir }) }), () => tool.run(args, ctx));
  } };
}

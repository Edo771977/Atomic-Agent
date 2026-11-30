import { AsyncLocalStorage } from "node:async_hooks";
import type { ApprovalGate } from "./approval-gate.js";

/** Host-only state. Never serialize a grant into an environment or runner record. */
export interface ToolExecutionContext {
  approvals: ApprovalGate;
  sessionId: string;
  tool: string;
  workdir: string;
  signal: AbortSignal;
  stateDir?: string;
  /** Host-only test seam; never taken from tool arguments or the child environment. */
  discoveryDir?: string;
  explicitCredits: number;
}
const store = new AsyncLocalStorage<ToolExecutionContext>();
export const VERIFY_TOOL_EXECUTION = Symbol("host verification execution");
export function createToolExecution(options: Omit<ToolExecutionContext, "explicitCredits">): ToolExecutionContext {
  return { ...options, explicitCredits: 0 };
}
export function currentToolExecution(): ToolExecutionContext | undefined { return store.getStore(); }
export function runInToolExecution<T>(context: ToolExecutionContext, fn: () => T): T { return store.run(context, fn); }
export function noteExplicitToolConsent(): void {
  const context = store.getStore();
  if (context) context.explicitCredits++;
}

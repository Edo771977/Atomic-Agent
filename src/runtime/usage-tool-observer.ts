import type { AgentLoopEvent } from "../agent/agent-contract.js";
import type { UsageHistoryStore, UsageHistoryContext } from "../session/usage-history.js";
import type { SessionUsageLedger } from "../session/usage-meter.js";
import { safeUsageId } from "../session/usage-history-projection.js";

interface PendingTool {
  tool: string;
  owner: string;
  permit: (() => boolean) | undefined;
  context: UsageHistoryContext | undefined;
  consumed: boolean;
}

/** Host event observation only: no dispatch, approval, model callback or inference. */
export function createUsageToolObserver(deps: {
  store: Pick<UsageHistoryStore, "contextFor" | "recordTool">;
  ledger: Pick<SessionUsageLedger, "ownerSessionId">;
  capture: (id: string | undefined) => (() => boolean) | undefined;
  isKnownTool: (name: string) => boolean;
}): (actor: string | undefined, event: AgentLoopEvent) => void {
  // One bounded batch per active actor. Keep consumed slots until the step
  // ends so duplicate results cannot count twice; late results are dropped.
  const steps = new Map<string, Map<number, PendingTool>>();
  return (actor, event) => {
    try {
      if (actor === undefined || !safeUsageId(actor)) return;
      if (event.type === "step_started") {
        steps.delete(actor);
        if (steps.size < 128) steps.set(actor, new Map());
        return;
      }
      if (event.type === "step_finished" || event.type === "loop_completed" || event.type === "loop_failed" || event.type === "turn_finished") {
        steps.delete(actor); return;
      }
      const step = event.type === "llm_event" ? event.event : undefined;
      if (!step || (step.type !== "tool_call_parsed" && step.type !== "tool_call_executed")) return;
      const batch = steps.get(actor);
      if (!batch || !Number.isInteger(step.batchIndex) || step.batchIndex < 0 || step.batchIndex >= 256
        || !Number.isInteger(step.batchSize) || step.batchSize < 1 || step.batchSize > 256 || step.batchIndex >= step.batchSize) return;
      if (step.type === "tool_call_parsed") {
        if (batch.has(step.batchIndex)) return;
        const tool = step.call.tool;
        if (!safeUsageId(tool) || tool === "reply" || tool === "finish" || !deps.isKnownTool(tool)) return;
        const owner = deps.ledger.ownerSessionId(actor);
        const permit = deps.capture(owner);
        batch.set(step.batchIndex, { tool, owner, permit, context: permit ? deps.store.contextFor(owner) : undefined, consumed: false });
        return;
      }
      const pending = batch.get(step.batchIndex);
      if (!pending || pending.consumed) return;
      pending.consumed = true;
      if (pending.tool !== step.result.tool || !Number.isFinite(step.durationMs) || step.durationMs! < 0
        || !deps.isKnownTool(pending.tool) || pending.permit?.() !== true || !pending.context) return;
      deps.store.recordTool(pending.tool, step.result.status === "error", pending.owner, pending.context);
    } catch { /* Optional local reporting cannot affect the tool/turn. */ }
  };
}

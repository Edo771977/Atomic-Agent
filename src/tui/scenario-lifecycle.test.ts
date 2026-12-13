/** Simulated UI reducer, with no synthetic inference events. */
import { expect, it } from "vitest";
import { createInitialTuiState } from "./tui-state.js";
import { reduceTuiState } from "./agent-event-reducer.js";
const session = { sessionId: "ordinary", workingDir: "D:/Project città", llamaUrl: "http://127.0.0.1:8080", browserChannel: "chrome", browserHeadless: true, approvalLevel: 1 as const, maxSteps: 10, skillCount: 0, completionMaxTokens: 1024, localBackendConfigured: false };
it("marks a human scenario active for normal stop keys, then clears approval/running state", () => {
  const idle = createInitialTuiState(session);
  const running = reduceTuiState(idle, { type: "local_operation_started", sessionId: "ordinary", operationId: 1, kind: "scenario" });
  expect(running.status).toBe("running");
  const approval = reduceTuiState(running, { type: "approval_requested", request: { approvalId: "a", sessionId: "ordinary", tool: "scenario.trust", category: "other", reason: "content trust" } });
  const ended = reduceTuiState(approval, { type: "local_operation_settled", sessionId: "ordinary", operationId: 1 });
  expect(ended.status).toBe("idle"); expect(ended.pendingApproval).toBeNull(); expect(ended.runStartedAt).toBeNull(); expect(ended.aborting).toBe(false);
  expect(ended.runHistory).toEqual(idle.runHistory);
});
it("does not settle a new real turn or another session with a stale scenario completion", () => {
  const idle = createInitialTuiState(session);
  const running = reduceTuiState(idle, { type: "local_operation_started", sessionId: "ordinary", operationId: 1, kind: "scenario" });
  const next = reduceTuiState(running, { type: "agent_event", event: { type: "turn_started", turnIndex: 0 } });
  expect(reduceTuiState(next, { type: "local_operation_settled", sessionId: "ordinary", operationId: 1 })).toBe(next);
  expect(reduceTuiState(idle, { type: "local_operation_started", sessionId: "another", operationId: 1, kind: "scenario" })).toBe(idle);
});

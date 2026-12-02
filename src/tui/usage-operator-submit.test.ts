import { expect, it, vi } from "vitest";
import { captureUsageOperatorContext } from "../sandbox/usage-operator-context.js";
import { runSlashCommand } from "./submit-handler.js";
import { createInitialTuiState, type TuiSessionInfo } from "./tui-state.js";
import type { TuiAppCallbacks } from "./tui-app.js";
import { runUsageHistoryCommand } from "./commands/usage-history-command.js";
vi.mock("../sandbox/tool-process-identity.js", () => ({ readProcessTable: () => new Map([[process.pid, { pid: process.pid, ppid: 1, startTime: "fixture" }]]) }));
vi.mock("../sandbox/tool-runner-registry.js", () => ({ findToolRunner: () => undefined }));
vi.mock("./commands/usage-history-command.js", () => ({ runUsageHistoryCommand: vi.fn() }));

it("takes global usage identity only from the host callback context, including subsequent opens", () => {
  const session: TuiSessionInfo = { sessionId: "fixture", workingDir: "/tmp", llamaUrl: "http://127.0.0.1:8080", browserChannel: "chrome",
    browserHeadless: false, approvalLevel: 5, maxSteps: 10, completionMaxTokens: 2048, skillCount: 0, localBackendConfigured: false };
  const state = createInitialTuiState(session); const dispatch = vi.fn();
  const context = captureUsageOperatorContext();
  const callbacks: TuiAppCallbacks = { usageOperatorContext: context, onApprovalDecision: vi.fn(), onAbort: vi.fn(), onQuit: vi.fn(), onMessageSubmitted: vi.fn() };
  for (const args of ["--json", "--projects --days 30"]) {
    runSlashCommand(`/usage ${args}`, state, dispatch, callbacks);
    expect(runUsageHistoryCommand).toHaveBeenLastCalledWith(args, dispatch, { operatorContext: context });
  }
  const forgedState = { ...state, usageOperatorContext: context };
  runSlashCommand("/usage --json", forgedState, dispatch, { ...callbacks, usageOperatorContext: undefined });
  expect(runUsageHistoryCommand).toHaveBeenLastCalledWith("--json", dispatch, { operatorContext: undefined });
});

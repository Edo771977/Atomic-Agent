import { expect, it } from "vitest";
import { dispatchSlashCommand } from "../commands/slash-command-handler.js";
import { reduceTuiState } from "../agent-event-reducer.js";
import { createInitialTuiState } from "../tui-state.js";
import { fakeSession } from "../test-fixtures.js";

it("opens detail explicitly and restores the ordinary folded view on reopen", () => {
  expect(dispatchSlashCommand("/context detail").actions).toEqual([{ type: "context_panel_detail_shown" }]);
  const detailed = reduceTuiState(createInitialTuiState(fakeSession()), { type: "context_panel_detail_shown" });
  expect(detailed.contextPanelDetail).toBe(true);
  const reopened = reduceTuiState(reduceTuiState(detailed, { type: "context_panel_closed" }), { type: "context_panel_toggled" });
  expect(reopened.contextPanelDetail).toBe(false);
});

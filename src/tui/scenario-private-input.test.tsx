/** Simulated Ink terminal: no child process, filesystem fixture or browser. */
import { render } from "ink-testing-library";
import { expect, it, vi } from "vitest";
import * as configs from "../config/index.js";
import { makeTuiEventBus, TuiApp, type TuiAppCallbacks } from "./tui-app.js";
import { createScenarioPrivateInput } from "./scenario-private-input.js";
const settle = () => new Promise(resolve => setTimeout(resolve, 60));
it("keeps private input out of frames, composer history and the event bus through the real TUI", async () => {
  const config = configs.getConfig();
  vi.spyOn(configs, "getConfig").mockReturnValue({
    ...config,
    browser: { ...config.browser, scenarios: { ...config.browser.scenarios, enabled: true } },
  });
  const port = createScenarioPrivateInput(), bus = makeTuiEventBus(), events: unknown[] = [], answers: (string | null)[] = [], sentinel = "PrivateUiSentinel987654";
  const original = bus.emit.bind(bus); vi.spyOn(bus, "emit").mockImplementation(action => { events.push(action); original(action); });
  const submit = vi.fn(), command = vi.fn(() => { void port.request({ name: "password", secret: true }, new AbortController().signal).then(answer => answers.push(answer)); });
  const callbacks: TuiAppCallbacks = { onAbort: () => {}, onQuit: () => {}, onApprovalDecision: () => {}, onMessageSubmitted: submit, onScenarioCommand: command };
  const app = render(<TuiApp scenarioInput={port} bus={bus} callbacks={callbacks} session={{ sessionId: "ordinary", workingDir: "D:/Project città/subproject", llamaUrl: "http://127.0.0.1:8080", browserChannel: "chrome", browserHeadless: true, approvalLevel: 1, maxSteps: 10, skillCount: 0, completionMaxTokens: 1024, localBackendConfigured: false }} />);
  try {
    await settle(); app.stdin.write("/scenario replay ordinary"); await settle(); app.stdin.write("\r"); await settle();
    expect(command).toHaveBeenCalledWith("replay ordinary"); expect(app.lastFrame()).toContain("Private scenario parameter");
    app.stdin.write(sentinel); await settle(); expect(app.frames.join("\n")).not.toContain(sentinel); expect(JSON.stringify(events)).not.toContain(sentinel);
    app.stdin.write("\r"); await settle(); expect(answers).toEqual([sentinel]); expect(port.snapshot()).toBeNull();
    app.stdin.write("\u001b[A"); await settle(); expect(app.frames.join("\n")).not.toContain(sentinel); expect(JSON.stringify(events)).not.toContain(sentinel); expect(submit).not.toHaveBeenCalled();
  } finally { app.unmount(); vi.restoreAllMocks(); }
});

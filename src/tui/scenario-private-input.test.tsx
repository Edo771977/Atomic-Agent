import type { ScenarioParameterPrompt } from "../tools/browser/scenario-contract.js";
/** Simulated Ink terminal: no child process, filesystem fixture or browser. */
import { render } from "ink-testing-library";
import { expect, it, vi } from "vitest";
import * as configs from "../config/index.js";
import { makeTuiEventBus, TuiApp, type TuiAppCallbacks } from "./tui-app.js";
import { createScenarioPrivateInput, ScenarioPrivatePrompt } from "./scenario-private-input.js";
const settle = () => new Promise(resolve => setTimeout(resolve, 60));
it.each([false, true])("keeps private input out of frames, history and the event bus, typed invalid %s", async typed => {
  const config = configs.getConfig();
  vi.spyOn(configs, "getConfig").mockReturnValue({
    ...config,
    browser: { ...config.browser, scenarios: { ...config.browser.scenarios, enabled: true } },
  });
  const port = createScenarioPrivateInput(), bus = makeTuiEventBus(), events: unknown[] = [], answers: (string | null)[] = [], sentinel = typed ? "Invalid_Sentinel_3208" : "PrivateUiSentinel987654";
  const original = bus.emit.bind(bus); vi.spyOn(bus, "emit").mockImplementation(action => { events.push(action); original(action); });
  const submit = vi.fn(), command = vi.fn(() => { void port.request(typed ? { name: "qty", type: "integer", secret: false } : { name: "password", secret: true }, new AbortController().signal).then(answer => answers.push(answer)); });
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

async function open(parameter: ScenarioParameterPrompt, mask?: (text: string) => string) {
  const port = createScenarioPrivateInput();
  const result = port.request(parameter, new AbortController().signal, mask);
  const view = render(<ScenarioPrivatePrompt port={port} />);
  await vi.waitFor(() => expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0));
  return { result, view };
}
it("chooses only from a list and ignores free input", async () => {
  const { result, view } = await open({ name: "unit", type: "enum", secret: false, values: ["pz", "kg"] });
  try {
    expect(view.lastFrame()).toContain("pz");
    view.stdin.write("bogus");
    view.stdin.write("\u001b[B"); await settle();
    view.stdin.write("\r");
    expect(await result).toBe("kg");
  } finally { view.unmount(); }
});
it("shows constraints and fixed retry advice, hides input and cancels on Esc", async () => {
  const { result, view } = await open({ name: "code", type: "code", secret: true, charset: "alnum-dash", minLength: 3, maxLength: 20, invalid: true });
  try {
    view.stdin.write("SECRET_SENTINEL");
    for (const part of ["Invalid", "alnum-dash", "3", "20"]) expect(view.lastFrame()).toContain(part);
    expect(view.frames.join("")).not.toContain("SECRET_SENTINEL");
    view.stdin.write("\u001b");
    expect(await result).toBeNull();
  } finally { view.unmount(); }
});

it.each(["x".repeat(2001), "bad\u0085"])("rejects an invalid paste without losing earlier input %#", async input => {
  const { result, view } = await open({ name: "note", type: "text", secret: false });
  try {
    view.stdin.write(" città !"); await settle();
    view.stdin.write("PasteSentinel" + input); await settle();
    expect(view.lastFrame()).toContain("Paste rejected");
    expect(view.frames.join("")).not.toContain("PasteSentinel");
    view.stdin.write("\x7f"); await settle();
    view.stdin.write("\r");
    expect(await result).toBe(" città ");
  } finally { view.unmount(); }
});
it("masks numeric bounds and displayed choices", async () => {
  for (const p of [{ type: "integer", min: 1, max: 42 }, { type: "enum", values: ["42"] }] as const) {
    const { view } = await open({ name: "unit", secret: false, ...p }, text => text.replaceAll("42", "[masked]"));
    try {
      expect(view.lastFrame()).toContain("[masked]");
      expect(view.frames.join("")).not.toContain("42");
    } finally { view.unmount(); }
  }
});

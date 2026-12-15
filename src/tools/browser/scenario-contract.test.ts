import { expect, it } from "vitest";
import { parseScenarioContract, SCENARIO_CAPABILITY } from "./scenario-contract.js";
const target = { role: "textbox", name: "Città" };
const ordinary = { version: 1, name: "local_flow", createdAt: "2026-12-01T10:00:00.000Z", params: [{ name: "password", secret: true }], steps: [
  { kind: "navigate", url: "https://example.invalid/path" }, { kind: "search", query: "ordinary query", engine: "duckduckgo" },
  { kind: "click", target: { role: "button", name: "Next" }, button: "left", modifiers: ["Shift"] },
  { kind: "type", target, param: "password", pressEnter: false }, { kind: "type", target, text: "ordinary\ntext" },
  { kind: "act", action: { action: "wait", ms: 1 } }, { kind: "act", target, action: { action: "select", values: ["Rome"] } },
] };
const parse = (value: unknown) => parseScenarioContract(JSON.stringify(value));
it("keeps all contracts inert and accepts ordinary metadata without recording or replay", () => {
  expect(parse(ordinary)).toEqual(ordinary);
  expect(Object.isFrozen(parse(ordinary)!.steps[0])).toBe(true);
  expect(SCENARIO_CAPABILITY).toEqual({ available: false, record: false, replay: false, store: false, reason: "inert-contract" });
  expect(Object.isFrozen(SCENARIO_CAPABILITY)).toBe(true);
});
it.each([{ version: 2 }, { name: "../secret" }, { createdAt: "tomorrow" }, { extra: "unreviewed" }, { steps: Array(201).fill(ordinary.steps[0]) }, { params: [{ name: "password", secret: true, value: "PRIVATE" }] }, { params: [{ name: "x", secret: true }, { name: "x", secret: false }] }])("rejects %j and accepts the ordinary document", change => {
  expect(parse({ ...ordinary, ...change })).toBeNull(); expect(parse(ordinary)).not.toBeNull();
});
it.each([
  { kind: "navigate", url: "javascript:alert(1)" }, { kind: "navigate", url: "https://name:PRIVATE@example.invalid" }, { kind: "navigate", url: "file://remote.invalid/share" },
  { kind: "type", target, text: "PRIVATE", param: "password" }, { kind: "type", target, param: "undeclared" },
  { kind: "click", target: { ...target, ref: "stale" } }, { kind: "click", target, approved: true },
  { kind: "act", target, action: { action: "upload", paths: ["/secret"] } }, { kind: "act", action: { action: "evaluate", script: "danger()" } },
  { kind: "act", action: { action: "wait", ms: 10001 } }, { kind: "act", action: { action: "hover" } },
  { kind: "act", action: { action: "dialog", accept: "yes" } }, { kind: "search", query: "x".repeat(2001) },
])("rejects unsupported or authority-bearing step %j and accepts an ordinary step", step => {
  expect(parse({ ...ordinary, steps: [step] })).toBeNull(); expect(parse(ordinary)).not.toBeNull();
});
it.each([
  { action: "back" }, { action: "forward" }, { action: "key", key: "Control+a" }, { action: "hover" },
  { action: "dialog", accept: true, text: "ordinary" }, { action: "wait", text: "Ready", state: "visible", timeoutMs: 30000 },
  { action: "wait", state: "hidden", timeoutMs: 30000 },
])("accepts bounded action data %j without invoking a backend", action => {
  expect(parse({ ...ordinary, steps: [{ kind: "act", target, action }] })).not.toBeNull();
});
it("preserves local-file metadata and literal code as inert text, never an executable step", () => {
  const steps = [{ kind: "navigate", url: "file:///R:/Project%20with%20spaces/SHORT~1/page.html" }, { kind: "type", target, text: "globalThis.SCENARIO_EXECUTED=true" }];
  expect(parse({ ...ordinary, steps })?.steps).toEqual(steps);
  expect((globalThis as Record<string, unknown>).SCENARIO_EXECUTED).toBeUndefined();
  expect(parseScenarioContract(" ".repeat(262145))).toBeNull(); expect(parseScenarioContract("{" )).toBeNull();
});

const check = { kind: "check", target: { role: "checkbox", name: "Salvato" }, state: "checked" };
it.each(["checkbox", "radio", "switch", "menuitemcheckbox"])("version 1 check %s", role => {
  const steps = [...ordinary.steps, check, { ...check, target: { role, name: "日本" }, state: "unchecked", timeoutMs: 30000, url: "https://example.test", pageDigest: "old" }];
  expect(parse({ ...ordinary, steps })?.steps).toEqual(steps);
});
it.each([{ target }, { target: { ...check.target, ref: "e1" } }, { value: true }, { state: "mixed" }, { timeoutMs: 30001 }, { timeoutMs: 0 }, { timeoutMs: 1.5 }])("rejects check %j", patch => {
  expect(parse({ ...ordinary, steps: [{ ...check, ...patch }] })).toBeNull();
  expect(parse({ ...ordinary, steps: [check] })).not.toBeNull();
});
it("round trips all prior step families without adding defaults", () => {
  const steps = [...ordinary.steps, { kind: "screen" }, ...["back","forward","hover"].map(action => ({ kind: "act", target, action: { action } })),
    ...[{ action: "key", key: "Enter" }, { action: "dialog", accept: true }, { action: "wait", state: "visible", timeoutMs: 30000 }]
      .map(action => ({ kind: "act", target, action }))];
  expect(parse({ ...ordinary, steps })).toEqual({ ...ordinary, steps });
});

it("adding check changes the canonical digest in memory", async () => {
  const { scenarioDigest } = await import("./scenario-store.js");
  const original = parse(ordinary)!;
  const changed = parse({ ...ordinary, steps: [...ordinary.steps, check] })!;
  expect(scenarioDigest(original)).not.toBe(scenarioDigest(changed));
});

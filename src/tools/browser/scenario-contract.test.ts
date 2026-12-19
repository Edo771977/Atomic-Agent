import { scenarioDigest } from "./scenario-store.js";
import { expect, it } from "vitest";
import { parseScenarioContract, acceptsScenarioValue, SCENARIO_CAPABILITY } from "./scenario-contract.js";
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

it("keeps the original digests without injecting a type", () => {
  expect(scenarioDigest(parse(ordinary)!)).toBe("c8c66964e799c4d9559073d05c116f7995e3a62f6601347ae6128bceac220d54");
  expect(scenarioDigest(parse({ ...ordinary, params: [], steps: [] })!)).toBe("b7b63d9b46f9605c164caf85ef39e9eddf8bd2d7452cc775f1e01c1bc1545299");
});
const typed = (fields: object) => parse({ ...ordinary, params: [{ name: "password", secret: true, ...fields }] });
it.each(["\u202e", "\u200b", "\u2060", "\ufeff", "\u200d", "\u0001", "\u0085", "\u061c"])("refuses deceptive enum text %j", mark => {
  const choice = (value: string) => typed({ type: "enum", secret: false, values: [value] });
  expect(choice("a" + mark + "b")).toBeNull();
  expect(choice("città 中文 العربية עברית 👩🏽‍💻")).not.toBeNull();
});
const choices = Array.from({ length: 50 }, (_, i) => String(i).padStart(100, "0"));
it.each([
  [{}, ["", " a "], ["\0"]],
  [{ type: "integer", min: -2, max: 999 }, ["-2", "999", "007"], ["-3", "1000", " 1", "1.0", "1e2", ""]],
  [{ type: "integer" }, ["9007199254740991"], ["9007199254740992"]],
  [{ type: "decimal", separator: "," }, ["-1,123456", "0"], ["1,1234567", "1.1", "1e3", ",2", "1,"]],
  [{ type: "decimal", separator: "." }, ["12.4"], ["1,4", "+", "2 "]],
  [{ type: "text", minLength: 2, maxLength: 2000 }, ["è ", "a".repeat(2000)], ["è", "x".repeat(2001)]],
  [{ type: "code", minLength: 3, maxLength: 4, charset: "alnum-dash" }, ["X-2", "Ab01"], ["é-2", "12", "12345", "a 1"]],
  [{ type: "code", charset: "alpha" }, ["abc"], ["a1", "é"]],
  [{ type: "code", charset: "digits" }, ["001"], ["0-1"]],
  [{ type: "code", charset: "alnum" }, ["a1"], ["x-"]],
  [{ type: "enum", secret: false, values: ["pz", "città"] }, ["pz", "città"], ["PZ", "pz "]],
  [{ type: "enum", secret: false, values: choices }, [choices[49]!], ["extra"]],
] as const)("validates parameter case %# without coercion", (fields, yes, no) => {
  const definition = typed(fields);
  expect(definition).not.toBeNull();
  const p = definition!.params[0]!;
  for (const value of yes) expect(acceptsScenarioValue(p, value)).toBe(true);
  for (const value of no) expect(acceptsScenarioValue(p, value)).toBe(false);
});
it.each([
  { type: "integer", min: 2, max: 1 }, { type: "integer", min: 1.5 }, { type: "integer", max: 2 ** 53 },
  { type: "text", minLength: 4, maxLength: 3 }, { type: "code", charset: "digits", maxLength: 2001 },
  { type: "decimal" }, { type: "decimal", separator: ":" }, { type: "text", charset: "digits" },
  { type: "code", charset: "toString" }, { type: "code", charset: "alpha", regex: ".*" },
  { type: "enum", values: ["secret"] }, { type: "date" }, { min: 1 },
  ...[[], ["a", "a"], ["a\n"], ["\u0080"], [1], ["a".repeat(101)], [...choices, "x"]]
    .map(values => ({ type: "enum", secret: false, values })),
])("rejects inconsistent definition %# and accepts ordinary use", fields => {
  expect(typed(fields)).toBeNull();
  expect(typed({ type: "enum", secret: false, values: ["pz"] })).not.toBeNull();
});
it.each([
  { kind: "navigate", url: "https://example.test", param: "password" },
  { kind: "navigate", url: { param: "password" } },
  { kind: "search", query: "city", param: "password" },
  { kind: "click", target: { ...target, param: "password" } },
  { kind: "act", target, action: { action: "hover", selector: { param: "password" } } },
])("rejects parameter placement %# outside type", step => {
  const params = [{ name: "password", type: "text", secret: true }];
  expect(parse({ ...ordinary, params, steps: [step] })).toBeNull();
  expect(parse({ ...ordinary, params })).not.toBeNull();
});

it.each([{ param: "password" }, { text: undefined }, { text: "" }, { text: "    " },
  { text: "x".repeat(201) }, { text: "a\u202eb" }, { text: "\u200b" }, { text: "\ud800" },
  { text: 3 }, { regex: true }, { timeoutMs: 0 }, { timeoutMs: 1.5 }, { timeoutMs: 30001 }])(
  "closes text step %# without changing older contracts", fields => {
    const step = { kind: "text", text: "Ordine salvato" };
    expect(parse({ ...ordinary, steps: [{ ...step, ...fields }] })).toBeNull();
    for (const valid of [step, { ...step, text: "x", timeoutMs: 1 },
      { ...step, text: "😀".repeat(200), url: "https://example.test", pageDigest: "a", timeoutMs: 30000 }]) {
      const updated = parse({ ...ordinary, steps: [...ordinary.steps, valid] });
      expect(updated?.steps.at(-1)).toEqual(valid);
      expect(scenarioDigest(updated!)).not.toBe(scenarioDigest(parse(ordinary)!));
    }
  });

const field = { kind: "value", target, value: "" };
const qty = { name: "qty", secret: false, type: "integer" };
it.each([{ value: undefined }, { value: null }, { param: "qty" }, { value: "a".repeat(201) },
  { value: "a\u202eb" }, { value: "\ud800" }, { value: "\n" }, { value: "\u200b" }, { regex: true },
  { target: { ...target, role: "checkbox" } }, { target: { ...target, ref: "e1" } },
  { timeoutMs: 0 }, { timeoutMs: 30001 }, { timeoutMs: 1.5 }])("closed value contract %#", patch => {
  const flow = (step: object) => parse({ ...ordinary, params: [qty], steps: [step] });
  expect(flow({ ...field, ...patch })).toBeNull();
  for (const role of ["textbox", "searchbox", "combobox", "spinbutton"]) {
    const step = { ...field, target: { ...target, role }, value: "😀".repeat(200), url: "https://example.test", pageDigest: "a", timeoutMs: 30000 };
    expect(flow(step)?.steps).toEqual([step]);
  }
  expect(flow({ ...field, timeoutMs: 1 })).not.toBeNull();
});
it.for([[], [{ ...qty, secret: true }], [{ name: "qty", secret: false }]])("value rejects private or untyped params %#", params => {
  const flow = { ...ordinary, steps: [{ kind: "value", target, param: "qty" }] };
  expect(parse({ ...flow, params })).toBeNull();
  expect(parse({ ...flow, params: [qty] })?.steps).toEqual(flow.steps);
});
it("pins five earlier byte encodings and digests before adding value", () => {
  const definitions = [ordinary, { ...ordinary, params: [], steps: [] }, { ...ordinary, steps: [...ordinary.steps, check] },
    { ...ordinary, params: [...ordinary.params, qty] }, { ...ordinary, steps: [...ordinary.steps, { kind: "text", text: "Ordine salvato" }] }];
  const hashes = definitions.map(def => {
    const parsed = parse(def)!;
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(def));
    return scenarioDigest(parsed);
  });
  expect(hashes).toEqual([
    "c8c66964e799c4d9559073d05c116f7995e3a62f6601347ae6128bceac220d54",
    "b7b63d9b46f9605c164caf85ef39e9eddf8bd2d7452cc775f1e01c1bc1545299",
    "5b5ef52d62fc2eb51eaa58da724f22ab40e3bf1f8d76a273e644dc9908416a97",
    "36e83b2e05a04f6ce7c33db7e3459a152d04a1cf5afeee3140f34b303ac4fb67",
    "0c8916e5c5661a878ca099c3a5b7cf6e5d215267378b8f6c2be7234107ea175e",
  ]);
  expect(scenarioDigest(parse({ ...ordinary, steps: [...ordinary.steps, field] })!)).not.toBe(hashes[0]);
});
it("preserves multiline textbox expectations byte for byte", () => {
  const flow = (value: string, role = "textbox") =>
    parse({ ...ordinary, steps: [{ ...field, target: { ...target, role }, value }] });
  for (const value of ["uno\ndue", "uno\r\ndue"]) {
    expect(flow(value)?.steps).toEqual([{ ...field, value }]);
    expect(flow(value, "searchbox")).toBeNull();
  }
  for (const value of ["uno\rdue", "\r\n", "a\n\u202eb", "a\t\nb", "a".repeat(199) + "\nb"]) expect(flow(value)).toBeNull();
});

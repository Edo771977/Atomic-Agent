import { expect, it } from "vitest";
import { parseScreenElementSnapshot, SCREEN_ELEMENTS_CAPABILITY } from "./screen-element-contract.js";
const owner = { sessionId: "local-session", appId: "local.editor", generation: "window:1" };
const element = { path: [0, 1], role: "AXButton", name: "Salva città", x: -100, y: 2, width: 40, height: 20, actions: ["AXPress"], enabled: true };
const snapshot = { version: 1, ...owner, elements: [element] };
const parse = (value: unknown) => parseScreenElementSnapshot(JSON.stringify(value), owner);
it("keeps valid platform-neutral element data immutable without advertising a backend or permissions", () => {
  expect(parse(snapshot)?.elements[0]).toEqual(element);
  expect(Object.isFrozen(parse(snapshot)!.elements[0]!.path)).toBe(true);
  expect(SCREEN_ELEMENTS_CAPABILITY).toEqual({ available: false, backend: false, permissionProbe: false, reason: "inert-contract" });
  expect(Object.isFrozen(SCREEN_ELEMENTS_CAPABILITY)).toBe(true);
});
it.each([{ version: 2 }, { sessionId: "another" }, { appId: "another" }, { generation: "stale" }, { extra: "unreviewed" }, { elements: Array(201).fill(element) }])("rejects %j and accepts the current owner's normal snapshot", change => {
  expect(parse({ ...snapshot, ...change })).toBeNull(); expect(parse(snapshot)).not.toBeNull();
});
it.each([{ path: [-1] }, { path: Array(15).fill(0) }, { width: 0 }, { x: null }, { role: "" }, { name: "x".repeat(121) }, { actions: Array(17).fill("AXPress") }, { actions: ["x".repeat(65)] }, { enabled: "yes" }, { text: "unknown" }])("rejects malformed element %j, retaining ordinary multi-monitor coordinates", change => {
  expect(parse({ ...snapshot, elements: [{ ...element, ...change }] })).toBeNull(); expect(parse(snapshot)).not.toBeNull();
});
it.each(["AXSecureTextField", "password", "text"])("does not return sensitive %s values", role => {
  const result = parse({ ...snapshot, elements: [{ ...element, role, sensitive: true, value: "PRIVATE" }] });
  expect(result?.elements[0]).not.toHaveProperty("value");
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  expect(parse({ ...snapshot, elements: [{ ...element, role: "AXTextField", value: "ordinary" }] })?.elements[0]?.value).toBe("ordinary");
});
it("does not return password-role values even without a sensitivity flag", () => {
  expect(parse({ ...snapshot, elements: [{ ...element, role: "AXSecureTextField", value: "PRIVATE" }] })?.elements[0]).not.toHaveProperty("value");
  expect(parse(snapshot)).not.toBeNull();
});
it("bounds encoded input before parsing and rejects non-JSON", () => {
  expect(parseScreenElementSnapshot(" ".repeat(65537), owner)).toBeNull();
  expect(parseScreenElementSnapshot("{", owner)).toBeNull();
  expect(parseScreenElementSnapshot("null", owner)).toBeNull();
  expect(parse(snapshot)).not.toBeNull();
});

it("truncates an ordinary long text value with a marker instead of dropping the snapshot", () => {
  const owner = { sessionId: "normal", appId: "project", generation: "1" };
  const value = "ordinary a/b // 1/2 react/jsx-runtime https://example.test ".repeat(4);
  const element = { path: [0], role: "textbox", name: "Notes", value, x: 1, y: 1, width: 10, height: 10, actions: [], enabled: true };
  const parse = (entry: typeof element) => parseScreenElementSnapshot(JSON.stringify({ version: 1, ...owner, elements: [entry] }), owner);
  const result = parse(element); expect(result).not.toBeNull(); expect(result!.elements[0]!.value).toBe(value.slice(0, 77) + "...");
  expect(parse({ ...element, value: "normal" })!.elements[0]!.value).toBe("normal");
  expect(parse({ ...element, role: "password" })!.elements[0]!.value).toBeUndefined();
});

it.each(["sk-proj-" + "Aa7b2cD9".repeat(14), "Bearer " + "a7B2c9D1".repeat(14), "API_KEY=" + "b3C8d1E7".repeat(14)])("omits an unmarked token value before any truncation: %s", value => {
  const result = parse({ ...snapshot, elements: [{ ...element, role: "textbox", value }] });
  expect(result).not.toBeNull(); expect(result!.elements[0]).not.toHaveProperty("value");
});
it("keeps ordinary long text with slashes, packages and URLs instead of treating it as a secret", () => {
  const value = "ordinary a/b // 1/2 react/jsx-runtime https://example.test ".repeat(4);
  expect(parse({ ...snapshot, elements: [{ ...element, role: "textbox", value }] })!.elements[0]!.value).toBe(value.slice(0, 77) + "...");
});

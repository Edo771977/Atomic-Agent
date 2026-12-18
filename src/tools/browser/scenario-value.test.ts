/** Simulated CDP. Getters fail the test on access, even if a refusal masks the error. */
import { expect, it, vi } from "vitest";
import { checkScenarioValue } from "./scenario-check.js";
import { PlaywrightBackend } from "./playwright-backend.js";

const different = "passo 2: valore del campo diverso da quello atteso";
const unknown = "passo 2: non verificabile, chiedi all’umano";
const ambiguous = "passo 2: ambiguo";
const refused = "passo 2: campo non verificabile";
const sentinel = "InertReadSentinel9281";
const url = "https://example.test/";
const frame = (id: string) => ({ url: () => url, _connection: { toImpl: () => ({ _id: id, _firedLifecycleEvents: new Set(["load"]) }) } });
it.each([
  ["present", "ok"], ["empty", "ok"], ["delay", "ok"], ["late", different], ["different", different],
  ["case", different], ["leading", different], ["trailing", different], ["spaces", different], ["decimal", different],
  ["NFC", "ok"], ["password", refused], ["changed", refused], ["file", refused], ["hidden", refused],
  ["cc-number", refused], ["current-password", refused], ["new-password", refused], ["one-time-code", refused],
  ["editable", refused], ["custom", refused], ["multiple", refused], ["select", "ok"], ["other-role", "ok"], ["file-button", refused], ["native-multiple", refused], ["textarea", "ok"],
  ["spin", "ok"], ["search", "ok"], ["custom-combo", refused], ["same", ambiguous], ["cross", ambiguous],
  ["duplicate", ambiguous], ["denied", unknown], ["bridge", unknown], ["discord", unknown],
  ["wrong-id", unknown], ["no-dom-value", unknown], ["wrong-option", unknown], ["no-ax", unknown],
  ["unreadable", unknown], ["missing", unknown], ["late-read", unknown], ["hidden-no-ax", refused],
] as const)("value %s", async (mode, outcome) => {
  vi.useFakeTimers();
  let polls = 0, forbidden = 0;
  const select = ["select", "multiple", "wrong-option", "other-role", "native-multiple"].includes(mode);
  const target = { name: "Quantità", role: select || mode === "custom-combo" ? "combobox" as const :
    mode === "search" ? "searchbox" as const : mode === "spin" ? "spinbutton" as const : "textbox" as const };
  const expected = mode === "empty" ? "" : mode === "decimal" ? "3,5" : mode === "spin" ? "3" : "Città Blu";
  const frames = [frame("main"), frame("child")];
  if (mode === "bridge") Object.assign(frames[0]!, { _connection: undefined });
  const tree = (id: string) => ({ frame: { id, loaderId: "doc" } });
  const actual = () => mode === "late" && polls < 3 || mode === "delay" && polls < 2 || mode === "different" ||
    mode === "changed" ? sentinel : mode === "case" ? expected.toLowerCase() :
    mode === "leading" ? " " + expected : mode === "trailing" ? expected + " " : mode === "decimal" ? "3.5" :
    mode === "spaces" ? "Città  Blu" : mode === "NFC" ? expected.normalize("NFD") : expected;
  const operations: string[] = [];
  const connect = async (owner: unknown) => ({
    detach() {},
    async send(method: string, args?: { frameId?: string }) {
      operations.push(method);
      if (method === "Page.getFrameTree") return { frameTree: owner === frames[1] ? tree("child") :
        { ...tree("main"), childFrames: mode === "cross" ? [] : [tree("child")] } };
      const blocked = outcome === refused && (mode !== "changed" || polls > 1) || outcome === ambiguous;
      if (method === "Accessibility.getFullAXTree") {
        const child = args?.frameId === "child";
        if (!child) polls++;
        if (child && mode === "denied") throw Error(sentinel);
        if (child && mode === "unreadable") return { nodes: [] };
        if (mode === "late-read" && !child) await new Promise(resolve => setTimeout(resolve, 260));
        const field = { role: { value: mode === "file-button" ? "button" : mode === "native-multiple" ? "listbox" : target.role }, name: { value: target.name }, backendDOMNodeId: 2,
          get value() {
            if (blocked || child) forbidden++;
            return mode === "empty" || mode === "no-ax" ? undefined : { value: mode === "spin" ? 3 : actual() };
          } };
        return { nodes: [{ frameId: args?.frameId, role: { value: "RootWebArea" } },
          ...(child ? ["cross", "same"].includes(mode) ? [field] : [] : mode === "missing" || mode === "hidden-no-ax" ? [] :
            mode === "duplicate" ? [field, field] : mode === "other-role"
              ? [field, { name: field.name, role: { value: "listbox" }, backendDOMNodeId: 7 }] : [field])] };
      }
      if (method !== "DOMSnapshot.captureSnapshot") throw Error("not read-only");
      const tag = select ? "SELECT" : mode === "textarea" ? "TEXTAREA" : mode === "custom" ? "DIV" : "INPUT";
      const type = mode === "file-button" ? "file" : mode === "hidden-no-ax" ? "hidden" : mode === "changed" && polls > 1 ? "password" : ["password", "hidden", "file"].includes(mode) ? mode : "text";
      const strings = ["main", tag, "type", type, "autocomplete", "section-x BILLING " + mode.toUpperCase(),
        "multiple", "", "contenteditable", "true", "OPTION", "#text", "", "aria-label", target.name];
      Object.defineProperty(strings, 12, { get() {
        if (blocked) forbidden++;
        return mode === "discord" || mode === "wrong-option" ? "different" : actual();
      } });
      const data = { index: [1], value: [mode === "empty" ? -1 : 12] };
      return { strings, documents: [{ frameId: 0, nodes: {
        backendNodeId: [1, mode === "wrong-id" ? 9 : 2, 3, 4], nodeName: [-1, 1, 10, 11], nodeType: [9, 1, 1, 3],
        attributes: [[], [2, 3, 4, 5, 13, 14, ...(mode.endsWith("multiple") ? [6, 7] : mode === "editable" ? [8, 9] : [])], [], []],
        parentIndex: [-1, 0, 1, 2], nodeValue: [-1, -1, -1, 12], optionSelected: { index: [2] },
        inputValue: mode === "no-dom-value" ? undefined : data, textValue: data,
      } }] };
    },
  });
  const page = { url: () => url, mainFrame: () => frames[0], frames: () => frames, context: () => ({ newCDPSession: connect }) };
  const backend = Object.assign(Object.create(PlaywrightBackend.prototype), { replayContextOnly: true,
    requireActivePage: async () => page, requestGuards: { throwIfRefused: vi.fn() } }) as PlaywrightBackend;
  const verify = vi.fn(async () => {});
  try {
    const exceptions: string[] = [];
    const promise = checkScenarioValue({ kind: "value", target, value: expected, timeoutMs: 250 }, expected, 2,
      new AbortController().signal, verify, () => backend.snapshot(), before => backend.scenarioValueState(target, expected, before)
        .catch(error => { if (mode !== "denied") exceptions.push(String(error)); throw error; }))
      .then(() => "ok", error => String(error.message));
    await vi.advanceTimersByTimeAsync(300);
    const result = await promise;
    expect(JSON.stringify({ result, exceptions })).not.toContain(sentinel);
    expect(result).toBe(outcome);
    expect(forbidden).toBe(0);
    if (outcome === ambiguous || outcome === refused && mode !== "changed") expect(polls).toBe(1);
    if (mode === "changed" || mode === "delay" || mode === "late") expect(polls).toBe(2);
    expect(verify.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(operations.every(op => ["Page.getFrameTree", "Accessibility.getFullAXTree", "DOMSnapshot.captureSnapshot"].includes(op))).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

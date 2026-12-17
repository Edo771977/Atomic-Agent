/** Simulated frame bridge, AX and layout snapshots. No browser or filesystem. */
import { expect, it, vi } from "vitest";
import { PlaywrightBackend } from "./playwright-backend.js";
import { checkScenarioText, currentScenarioRead } from "./scenario-check.js";

const expected = "Città salvata";
const missing = "passo 2: testo atteso non trovato";
const ambiguous = "passo 2: testo ambiguo o presente in un frame";
const unknown = "passo 2: non verificabile, chiedi all’umano";
const url = "https://example.test/";
const frame = (id: string) => ({ url: () => url, _connection: { toImpl: () => ({ _id: id, _firedLifecycleEvents: new Set(["load"]) }) } });

it.each([
  ["iframe-div", ambiguous], ["cross-div", ambiguous], ["iframe-button", ambiguous],
  ["present", "ok"], ...["heading", "cell", "LabelText", "status", "alert"].map(role => [role, "ok"]),
  ["attribute", missing], ["control", missing], ["empty", unknown], ["absent", missing], ["delay", "ok"], ["late", missing], ["twice", ambiguous],
  ["partial", missing], ["case", missing], ["NFC", "ok"], ["split", missing], ["INPUT", missing],
  ["TEXTAREA", missing], ["password", missing], ["SELECT", missing], ["editable", missing],
  ["aria-label", missing], ["hidden", missing], ["opacity", missing], ["frame", ambiguous], ["cross", ambiguous],
  ["only-frame", ambiguous], ["denied", unknown], ["detached", unknown], ["loader", unknown],
  ["bridge", "passo 2: non verificabile, collegamento interno al browser non disponibile, chiedi all’umano"],
])("exact static text %s", async (mode, outcome) => {
  vi.useFakeTimers();
  const frames = [frame("root"), frame("child")];
  if (mode === "bridge") Object.assign(frames[1]!, { _connection: {} });
  const remote = mode === "cross-div" || mode === "cross" || mode === "denied";
  let polls = 0, trees = 0;
  const tree = (id: string) => ({ frame: { id, loaderId: "doc" } });
  const connect = async (target: unknown) => ({
    detach: vi.fn(),
    send: async (method: string, args?: { frameId?: string; computedStyles?: string[] }) => {
      if (method === "Page.getFrameTree") {
        if (target === frames[1]) {
          if (mode === "denied") throw Error("PAGE_SENTINEL");
          return { frameTree: tree("child") };
        }
        const root = tree("root");
        if (mode === "loader" && trees++) root.frame.loaderId = "changed";
        return { frameTree: { ...root, childFrames: remote ? [] : [tree("child")] } };
      }
      if (method === "DOMSnapshot.captureSnapshot") {
        const tag = mode.endsWith("-div") ? "DIV" : mode === "iframe-button" ? "BUTTON" :
          mode === "password" ? "INPUT" : ["INPUT", "SELECT", "TEXTAREA"].includes(mode) ? mode : "P";
        const strings = ["root", "child", "#document", tag, "#text", "visible", "1", "0", "contenteditable", "true", expected];
        const defaults: Record<string, string> = { "font-size": "16px", clip: "auto", "clip-path": "none", position: "static", "overflow-x": "visible", "overflow-y": "visible",
      "border-width": "0px", padding: "0px", margin: "0px" };
        const extra = args!.computedStyles!.slice(2).map(key => strings.push(defaults[key]!) - 1);
        const documents = [0, 1].map(frameId => ({ frameId, contentWidth: 800, contentHeight: 600,
          nodes: { backendNodeId: [1, 2, 3, 4], nodeName: [2, 3, 4, 4], nodeType: [9, 1, 3, 3], parentIndex: [-1, 0, 1, 1],
            attributes: [[], mode === "editable" ? [8, 9] : [], [], []] },
          layout: { text: [-1, 10, 10], nodeIndex: [1, 2, 3], styles: [[mode === "opacity" ? 7 : 6, 5, ...extra], [6, 5, ...extra], [6, 5, ...extra]],
            bounds: Array(3).fill([0, 0, 50, 20]) },
        }));
        return { strings, documents };
      }
      if (method !== "Accessibility.getFullAXTree") throw Error("unexpected browser operation");
      const child = args?.frameId === "child";
      if (!child) polls++;
      const show = child ? ["frame", "cross", "only-frame", "iframe-div", "cross-div", "iframe-button"].includes(mode) :
        !["absent", "only-frame"].includes(mode) && polls > (mode === "delay" ? 1 : mode === "late" ? 2 : 0);
      const value = mode === "partial" ? expected + " davvero" : mode === "case" ? expected.toLowerCase() :
        mode === "NFC" ? "Citta\u0300   salvata" : expected;
      const values = !show ? [] : mode === "split" ? expected.split(" ") : mode === "twice" ? [value, value] : [value];
      if (mode === "empty" && child) return { nodes: [] };
      const container = child && mode.endsWith("-div") ? "generic" : child && mode === "iframe-button" ? "button" :
        ["heading", "cell", "LabelText", "status", "alert"].includes(mode) ? mode : "paragraph";
      return { nodes: [
        { nodeId: "1", frameId: args?.frameId, role: { value: "RootWebArea" } },
        { nodeId: "2", parentId: "1", role: { value: container }, properties: mode === "control" ? [{ name: "editable" }] : [] },
        ...values.map((text, i) => ({ nodeId: String(i + 3), parentId: "2", ignored: mode === "hidden",
          backendDOMNodeId: mode === "detached" ? 99 : i + 3, role: { value: mode === "aria-label" ? "heading" : "StaticText" },
          name: { value: text, sources: [{ type: mode === "attribute" ? "attribute" : "contents" }] } })),
      ] };
    },
  });
  const page = { url: () => url, mainFrame: () => frames[0], frames: () => frames, context: () => ({ newCDPSession: connect }) };
  const backend = Object.assign(Object.create(PlaywrightBackend.prototype), { replayContextOnly: true,
    requireActivePage: async () => page, requestGuards: { throwIfRefused: vi.fn() } });
  try {
    const result = checkScenarioText({ kind: "text", text: expected, timeoutMs: 250 }, 2, new AbortController().signal,
      async () => {}, () => backend.snapshot(), (before, text) => backend.scenarioTextState(text, before))
      .then(() => "ok", error => error.message);
    await vi.advanceTimersByTimeAsync(300);
    expect(await result).toBe(outcome);
    if (outcome === ambiguous) expect(polls).toBe(1);
    if (outcome === missing || mode === "delay") expect(polls).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it.each([false, true])("handles a blocked final poll after confirmed absence, iframe %s", async isolated => {
  vi.useFakeTimers();
  let calls = 0;
  try {
    const result = checkScenarioText({ kind: "text", text: expected, timeoutMs: 200 }, 2, new AbortController().signal,
      async () => {}, async () => ({ url }), async () => {
        if (++calls === 1) return "absent";
        currentScenarioRead()!.poll.isolatedFrame = isolated;
        return new Promise<never>(() => {});
      }).then(() => "ok", error => error.message);
    await vi.advanceTimersByTimeAsync(201);
    expect(await result).toBe(isolated ? unknown : missing);
    expect(calls).toBe(2);
  } finally { vi.useRealTimers(); }
});

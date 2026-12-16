/** Simulated CDP and guarded replay page. */
import { expect, it, vi } from "vitest";
import { PlaywrightBackend } from "./playwright-backend.js";

it.each([
  ["true", false, "checked"], ["false", false, "unchecked"],
  ["false", true, "ambiguous"], ["absent", true, "missing"],
] as const)("reads main frame %s, duplicate in frame %s", async (checked, duplicate, expected) => {
  const url = "https://example.test/";
  const box = (frameId: string, value: string) => ({
    frameId, role: { value: "checkbox" }, name: { value: "Salvato" },
    properties: [{ name: "checked", value: { value } }],
  });
  const session = {
    send: vi.fn(async (method: string, params?: { frameId?: string }) => {
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main", loaderId: "doc" }, childFrames: [{ frame: { id: "child", loaderId: "childDoc" } }] } };
      expect(method).toBe("Accessibility.getFullAXTree");
      const nodes = [...(checked === "absent" ? [] : [box("main", checked)]), ...(duplicate ? [box("child", "true")] : [])];
      // Include a foreign node to exercise filtering even with a scoped query.
      return { nodes: [...nodes.filter(node => node.frameId === params?.frameId), box("unrelated", "true")] };
    }),
    detach: vi.fn(),
  };
  const page = { url: () => url, frames: () => [{}, {}], context: () => ({ newCDPSession: () => session }) };
  const requestGuards = { throwIfRefused: vi.fn() };
  const backend = Object.assign(Object.create(PlaywrightBackend.prototype), {
    replayContextOnly: true, requireActivePage: async () => page, requestGuards,
  });
  expect(await backend.scenarioCheckedState("checkbox", "Salvato", url, checked === "true" || checked === "absent" ? "checked" : undefined)).toBe(expected);
  expect(requestGuards.throwIfRefused.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(session.detach).toHaveBeenCalledOnce();
  expect(await backend.scenarioCheckedState("checkbox", "Salvato", url + "changed")).toBeUndefined();
  backend.replayContextOnly = false;
  expect(await backend.scenarioCheckedState("checkbox", "Salvato", url)).toBeUndefined();
  expect(session.detach).toHaveBeenCalledOnce();
});

it.each(["hidden", "extra", "limit", "over", "hash", "query", "origin", "path", "reload", "abort", "deadline"])("frame safety %s", async mode => {
  const count = mode === "limit" ? 32 : mode === "over" ? 33 : 2;
  const seen = mode === "hidden" ? 1 : mode === "extra" ? 3 : count;
  const url = "https://example.test/a?q=1";
  const controller = new AbortController();
  let resume!: () => void;
  const slow = new Promise<void>(resolve => { resume = resolve; });
  let trees = 0;
  const session = {
    send: vi.fn(async (method: string, params?: { frameId?: string }) => {
      if (method === "Page.getFrameTree") return { frameTree: {
        frame: { id: "main", loaderId: mode === "reload" && trees++ ? "new" : "doc" },
        childFrames: Array.from({ length: seen - 1 }, (_, i) => ({ frame: { id: String(i), loaderId: "child" } })),
      } };
      if (mode === "deadline" || mode === "abort") await slow;
      return { nodes: params?.frameId === "main" ? [{ role: { value: "checkbox" }, name: { value: "Salvato" },
        properties: [{ name: "checked", value: { value: "true" } }] }] : [] };
    }),
    detach: vi.fn(async () => {}),
  };
  const page = { url: () => url, frames: () => Array(count), context: () => ({ newCDPSession: () => session }) };
  const backend = Object.assign(Object.create(PlaywrightBackend.prototype), {
    replayContextOnly: true, requireActivePage: async () => page, requestGuards: { throwIfRefused: vi.fn() },
  });
  const before = mode === "hash" ? url + "#old" : mode === "path" ? url.replace("/a", "/b") :
    mode === "query" ? url + "2" : mode === "origin" ? url.replace("example", "other") : url;
  vi.useFakeTimers();
  try {
    const response = backend.scenarioCheckedState("checkbox", "Salvato", before, undefined, controller.signal).catch(() => undefined);
    if (mode === "deadline" || mode === "abort") {
      await vi.advanceTimersByTimeAsync(0);
      if (mode === "deadline") setTimeout(() => controller.abort(), 50); else controller.abort();
      await vi.advanceTimersByTimeAsync(50);
      expect(session.detach).toHaveBeenCalledOnce();
      resume();
    }
    expect(await response).toBe(["limit", "hash"].includes(mode) ? "checked" : undefined);
    if (["hidden", "extra", "over", "deadline", "abort"].includes(mode))
      expect(session.send.mock.calls.filter(([m]) => m.startsWith("Accessibility"))).toHaveLength(["deadline", "abort"].includes(mode) ? 1 : 0);
  } finally { vi.useRealTimers(); }
});

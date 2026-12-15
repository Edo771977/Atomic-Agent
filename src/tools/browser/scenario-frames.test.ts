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
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main" }, childFrames: [{ frame: { id: "child" } }] } };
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

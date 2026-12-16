/** Simulated CDP and guarded replay page. */
import { expect, it, vi } from "vitest";
import { checkScenarioState } from "./scenario-check.js";
import { PlaywrightBackend } from "./playwright-backend.js";

function frame(id: string, loaded = true) {
  return { _connection: { toImpl: () => ({ _id: id, _firedLifecycleEvents: new Set(loaded ? ["load"] : []) }) } };
}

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
      return { nodes: [{ frameId: params?.frameId }, ...nodes.filter(node => node.frameId === params?.frameId), box("unrelated", "true")] };
    }),
    detach: vi.fn(),
  };
  const frames = [frame("main"), frame("child")];
  const page = { url: () => url, mainFrame: () => frames[0], frames: () => frames, context: () => ({ newCDPSession: () => session }) };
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
        properties: [{ name: "checked", value: { value: "true" } }] }] : [{ frameId: params?.frameId }] };
    }),
    detach: vi.fn(async () => {}),
  };
  const frames = Array.from({ length: count }, (_, i) => frame(i ? String(i - 1) : "main"));
  const page = { url: () => url, mainFrame: () => frames[0], frames: () => frames, context: () => ({ newCDPSession: () => session }) };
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

it.each(["checked", "unchecked", "duplicate", "denied", "empty", "loading", "loader", "wrong", "same-size", "abort", "over", "limit", "nested", "swap", "wrong-ax"])(
  "isolated frame %s", async mode => {
    const url = "https://example.test/";
    const controller = new AbortController();
    const frames = [frame("main"), frame("remote", mode !== "loading")];
    if (mode === "over" || mode === "limit") frames.push(...Array.from({ length: mode === "limit" ? 30 : 31 }, (_, i) => frame(String(i))));
    if (mode === "nested") frames.push(frame("nested"));
    const box = { role: { value: "checkbox" }, name: { value: "Salvato" },
      properties: [{ name: "checked", value: { value: String(mode !== "unchecked") } }] };
    const tree = (id: string) => ({ frame: { id, loaderId: id === "remote" && mode === "loader" ? "" : "doc" } });
    const main = { detach: vi.fn(), send: vi.fn(async (method: string, params?: { frameId: string }) =>
      method === "Page.getFrameTree" ? { frameTree: { ...tree("main"), childFrames: mode === "same-size" ? [tree("alien")] : [] } }
        : { nodes: params?.frameId === "main" ? [box] : [] }) };
    const remote = { detach: vi.fn(), send: vi.fn(async (method: string, params?: { frameId: string }) => {
      if (method === "Page.getFrameTree") return { frameTree: { ...tree(mode === "wrong" ? "alien" : "remote"),
        childFrames: mode === "nested" ? [tree("nested")] : mode === "limit" ? frames.slice(2).map((_, i) => tree(String(i))) : [] } };
      if (mode === "abort") controller.abort();
      if (mode === "swap") frames[1] = replacement;
      if (mode === "wrong-ax") return { nodes: [{ frameId: "alien" }] };
      return { nodes: mode === "empty" ? [] : [{ frameId: params?.frameId }, ...(mode === "duplicate" || params?.frameId === "nested" ? [box] : [])] };
    }) };
    const replacement = frame("replacement");
    const replacementSession = { detach: vi.fn(), send: async () => ({ frameTree: tree("replacement") }) };
    const connect = vi.fn(async (target: unknown) => {
      if (target === replacement) return replacementSession;
      if (target === page) return main;
      if (target !== frames[1] || mode === "denied") throw Error("sentinel");
      return remote;
    });
    const page = { url: () => url, mainFrame: () => frames[0], frames: () => frames, context: () => ({ newCDPSession: connect }) };
    const backend = Object.assign(Object.create(PlaywrightBackend.prototype), {
      replayContextOnly: true, requireActivePage: async () => page, requestGuards: { throwIfRefused: vi.fn() },
    });
    const originalChild = frames[1];
    const result = await backend.scenarioCheckedState("checkbox", "Salvato", url, "checked", controller.signal).catch(() => undefined);
    expect(result).toBe(mode === "duplicate" || mode === "nested" ? "ambiguous" :
      mode === "limit" ? "checked" : mode === "checked" || mode === "unchecked" ? mode : undefined);
    if (mode === "over") expect(main.send).not.toHaveBeenCalled();
    else if (!["same-size", "loading"].includes(mode)) {
      expect(connect).toHaveBeenCalledWith(originalChild);
      if (mode !== "denied") expect(remote.detach).toHaveBeenCalledOnce();
    }
    if (mode === "abort") expect(controller.signal.aborted).toBe(true);
    if (mode === "swap") expect(replacementSession.detach).toHaveBeenCalledOnce();
    for (const [method] of [...main.send.mock.calls, ...remote.send.mock.calls])
      expect(["Page.getFrameTree", "Accessibility.getFullAXTree"]).toContain(method);
  });

it.each(["checked", "unchecked", "timeout", "refused", "ambiguous", "no bridge", "broken bridge"])("bounded OOPIF poll %s", async mode => {
  const url = "https://example.test/";
  const frames = ["main", "child"].map(id => ({ ...frame(id), url: () => url, evaluate: async () => [] }));
  if (mode === "no bridge") Object.assign(frames[0]!, { _connection: undefined });
  if (mode === "broken bridge") frames[1]!._connection.toImpl = () => { throw Error("FRAME_PRIVATE_SENTINEL"); };
  const target = { role: "checkbox", name: "Salvato" };
  const box = { role: { value: target.role }, name: { value: target.name },
    properties: [{ name: "checked", value: { value: String(mode === "checked") } }] };
  let reads = 0;
  const detach = vi.fn();
  const connect = vi.fn(async (owner: unknown) => {
    const child = owner === frames[1];
    const id = child ? "child" : "main";
    if (child && mode === "refused") throw Error("FRAME_PRIVATE_SENTINEL");
    return { detach, send: async (method: string) => {
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id, loaderId: "doc" } } };
      if (child && ++reads === 2 && mode === "timeout") return new Promise(() => {});
      return { nodes: [{ frameId: id }, ...(!child || mode === "ambiguous" ? [box] : [])] };
    } };
  });
  const page = { url: () => url, mainFrame: () => frames[0], frames: () => frames, context: () => ({ newCDPSession: connect }),
    title: async () => "", locator: () => ({ ariaSnapshot: async () => '- checkbox "Salvato" [ref=e1]' }) };
  const backend = Object.assign(Object.create(PlaywrightBackend.prototype), { replaySecretOwners: new Set(),
    replayContextOnly: true, requireActivePage: async () => page, requestGuards: { throwIfRefused: vi.fn() } });
  vi.useFakeTimers();
  try {
    const outcome = checkScenarioState({ kind: "check", target: { ...target, role: "checkbox" }, state: "checked", timeoutMs: 200 },
      3, new AbortController().signal, 10, async () => {}, () => backend.snapshot({ full: true }),
      (before, explicit) => backend.scenarioCheckedState(target.role, target.name, before, explicit))
      .then(() => "passed", error => error.message);
    await vi.advanceTimersByTimeAsync(201);
    expect(await outcome).toBe(mode === "checked" ? "passed" : mode === "unchecked" ? "passo 3: verifica fallita (atteso checked)" :
      mode.endsWith("bridge") ? "passo 3: non verificabile, collegamento interno al browser non disponibile, chiedi all’umano" :
      mode === "ambiguous" ? "passo 3: bersaglio mancante o ambiguo" : "passo 3: non verificabile, chiedi all’umano");
    if (mode === "timeout") expect(reads).toBe(2);
    expect(detach).toHaveBeenCalledTimes(connect.mock.calls.length - Number(mode === "refused"));
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

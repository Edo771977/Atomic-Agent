import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  describeReclaim,
  isPortOpen,
  reclaimManagedPort,
  type ReclaimDeps,
  type ReclaimRequest,
} from "./port-reclaim.js";
import type { PortHolder } from "./port-holder.js";

const OWN = "/home/op/.atomic-agent/models";
const QA = "/tmp/aa-qa-before/models";

const req: ReclaimRequest = {
  port: 19091,
  role: "chat",
  ownDataDir: OWN,
  alias: "qwen-3.8-27b-uncensored",
  avoidPorts: [19092],
};

function deps(over: Partial<ReclaimDeps> & { holder?: PortHolder | null; open?: Set<number> }): ReclaimDeps & {
  stopped: number[];
  pidFiles: Array<[string, string, number]>;
} {
  const open = over.open ?? new Set([19091]);
  const stopped: number[] = [];
  const pidFiles: Array<[string, string, number]> = [];
  return {
    findHolder: async () => (over.holder === undefined ? null : over.holder),
    servedModels: async () => null,
    verifyHolder: async h => ({ record: { pid: h.pid, pidStartTimeMs: 1700000000000, pidExecutable: h.executable! },
      readIdentity: async () => ({ pidStartTimeMs: 1700000000000, pidExecutable: h.executable! }) }),
    stateDirInUse: async () => false,
    liveSessions: () => false,
    stopProcess: async (pid) => {
      stopped.push(pid);
      open.delete(req.port);
    },
    portOpen: async (p) => open.has(p),
    writePidFile: (d, role, pid) => pidFiles.push([d, role, pid]),
    samePath: (a, b) => a === b,
    waitMs: 50,
    ...over,
    stopped,
    pidFiles,
  };
}

const holder = (dir: string | null, pid = 46051): PortHolder => ({
  pid,
  executable: dir ? `${dir}/backend/llama-server` : "/Applications/Other.app/llama-server",
  atagDataDir: dir,
});

describe("reclaimManagedPort", () => {
  it("restarts a verified server whose catalog matches but health is not ready", async () => {
    const d = deps({ holder: holder(OWN), servedModels: async () => [req.alias], healthy: async () => false });
    const outcome = await reclaimManagedPort({ ...req, move: false }, d);
    expect(outcome).toMatchObject({ kind: "stopped", why: expect.stringContaining("health check did not pass") });
    expect(d.stopped).toEqual([46051]);
  });

  it("keeps a foreign holder on the configured port without searching another port", async () => {
    const d = deps({ holder: holder(null) });
    const probe = vi.fn(d.portOpen);
    d.portOpen = probe;
    const outcome = await reclaimManagedPort({ ...req, move: false }, d);
    expect(outcome).toMatchObject({ kind: "held" });
    expect(d.stopped).toEqual([]);
    expect(probe.mock.calls).toEqual([[req.port]]);
  });

  it.each(["deleted", "old"])("describes an unregistered previous managed image truthfully: %s", async kind => {
    const dir = mkdtempSync(join(tmpdir(), "previous-image-warning-"));
    try {
      const backend = join(dir, kind === "old" ? "backend.old" : "backend"); mkdirSync(backend);
      writeFileSync(join(backend, "backend-version.json"), "{}");
      const executable = join(backend, "llama-server") + (kind === "deleted" ? " (deleted)" : "");
      const d = deps({ holder: { pid: 46051, executable, atagDataDir: null } });
      const result = await reclaimManagedPort({ ...req, ownDataDir: dir }, d);
      expect(result).toMatchObject({ kind: "moved" });
      expect(result.kind === "moved" && result.why).toContain("previous managed engine image");
      expect(result.kind === "moved" && result.why).not.toContain("not an atomic-agent server");
      expect(d.stopped).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("leaves even an installed llama-server alone when the registered start identity is unknown", async () => {
    const d = deps({ holder: holder(OWN), verifyHolder: async () => null, servedModels: vi.fn(async () => [req.alias]) });
    expect(await reclaimManagedPort(req, d)).toMatchObject({ kind: "moved" });
    expect(d.stopped).toEqual([]);
    expect(d.pidFiles).toEqual([]);
    expect(d.servedModels).not.toHaveBeenCalled();
  });

  it("does nothing on a free port", async () => {
    const d = deps({ open: new Set() });
    expect(await reclaimManagedPort(req, d)).toEqual({ kind: "free" });
    expect(d.stopped).toEqual([]);
  });

  it("stops another state dir's leftover that nothing of that dir is using (the /tmp/aa-qa-before case)", async () => {
    const d = deps({ holder: holder(QA) });
    const out = await reclaimManagedPort(req, d);
    expect(out).toMatchObject({ kind: "stopped", pid: 46051 });
    expect(d.stopped).toEqual([46051]);
    expect(describeReclaim(out, "chat server", 19091)).toBe(
      `local-llm: chat server — stopped a leftover llama-server pid 46051 (llama-server): nothing of ${QA} is running`,
    );
  });

  it("never stops another state dir's server while that dir is in use — by a session marker or an open sessions.sqlite", async () => {
    for (const over of [{ liveSessions: () => true }, { stateDirInUse: async () => true }]) {
      const d = deps({ holder: holder(QA), ...over });
      const out = await reclaimManagedPort(req, d);
      expect(out).toMatchObject({ kind: "moved", port: 19093 });
      expect(d.stopped).toEqual([]);
    }
  });

  it("never stops a server that is not atomic-agent's; moves past the embedding port", async () => {
    const d = deps({ holder: holder(null) });
    const out = await reclaimManagedPort(req, d);
    expect(out).toMatchObject({ kind: "moved", port: 19093 });
    expect(d.stopped).toEqual([]);
    const message = describeReclaim(out, "chat server", 19091)!;
    expect(message).toContain("not an atomic-agent server");
    expect(message).toContain("pid 46051 still holds port 19091");
    expect(message).not.toMatch(/kill -TERM|taskkill/);
    expect(message).toContain("free that port in its owning app or choose another port");
  });

  it("never stops a holder it cannot identify", async () => {
    const d = deps({ holder: null });
    expect(await reclaimManagedPort(req, d)).toMatchObject({ kind: "moved", port: 19093 });
    expect(d.stopped).toEqual([]);
  });

  it("adopts our own server when it already serves the model, writing its pid", async () => {
    const d = deps({ holder: holder(OWN, 61655), servedModels: async () => ["qwen-3.8-27b-uncensored"] });
    expect(await reclaimManagedPort(req, d)).toEqual({ kind: "adopted", pid: 61655 });
    expect(d.pidFiles).toEqual([[OWN, "chat", 61655]]);
    expect(d.stopped).toEqual([]);
  });

  it("stops our own server when it serves another model", async () => {
    const d = deps({ holder: holder(OWN, 61655), servedModels: async () => ["gemma-4-12b"] });
    const out = await reclaimManagedPort(req, d);
    expect(out).toMatchObject({ kind: "stopped", pid: 61655 });
    expect((out as { why: string }).why).toContain("it served gemma-4-12b, not qwen-3.8-27b-uncensored");
  });

  it("moves when a stopped holder does not let go of the port", async () => {
    const d = deps({ holder: holder(QA), stopProcess: async () => {} });
    const out = await reclaimManagedPort(req, d);
    expect(out).toMatchObject({ kind: "moved", port: 19093 });
    expect((out as { why: string }).why).toContain("but it did not release the port");
  });

  it("skips ports that are also taken", async () => {
    const d = deps({ holder: holder(null), open: new Set([19091, 19093, 19094]) });
    expect(await reclaimManagedPort(req, d)).toMatchObject({ kind: "moved", port: 19095 });
  });

  it("the embedding role writes the embedding pid file", async () => {
    const d = deps({ holder: holder(OWN, 5), servedModels: async () => ["nomic-embed-text-v1.5"] });
    await reclaimManagedPort({ ...req, role: "embedding", port: 19091, alias: "nomic-embed-text-v1.5" }, d);
    expect(d.pidFiles).toEqual([[OWN, "embedding", 5]]);
  });
});

describe("reclaimManagedPort with move: false (models start, ATO-2458)", () => {
  const keep: ReclaimRequest = { ...req, move: false };

  it("leaves a stranger on the port: held, nothing stopped, no other port probed", async () => {
    const probed: number[] = [];
    const d = deps({ holder: holder(null) });
    d.portOpen = async (p) => (probed.push(p), p === 19091);
    const out = await reclaimManagedPort(keep, d);
    expect(out).toEqual({
      kind: "held",
      why: expect.stringContaining("which is not an atomic-agent server"),
    });
    expect(d.stopped).toEqual([]);
    expect(probed.every((p) => p === 19091)).toBe(true);
  });

  it("never moves off another state dir that is still in use, nor off a holder that would not let go", async () => {
    for (const d of [
      deps({ holder: holder(QA), liveSessions: () => true }),
      deps({ holder: holder(QA), stopProcess: async () => {} }),
      deps({ holder: null }),
    ]) {
      expect(await reclaimManagedPort(keep, d)).toMatchObject({ kind: "held" });
    }
  });

  it("still stops another state dir's abandoned server and our own wedged one, and adopts our own", async () => {
    const leftover = deps({ holder: holder(QA) });
    expect(await reclaimManagedPort(keep, leftover)).toMatchObject({ kind: "stopped", pid: 46051 });
    const wrongModel = deps({ holder: holder(OWN, 61655), servedModels: async () => ["gemma-4-12b"] });
    expect(await reclaimManagedPort(keep, wrongModel)).toMatchObject({ kind: "stopped", pid: 61655 });
    const same = deps({ holder: holder(OWN, 61655), servedModels: async () => [req.alias] });
    expect(await reclaimManagedPort(keep, same)).toEqual({ kind: "adopted", pid: 61655 });
  });
});

describe("reclaimManagedPort under Atomic Core", () => {
  it("does not unload Core after cancellation during ownership validation", async () => {
    const controller = new AbortController();
    const unload = vi.fn(async () => true);
    const d = deps({
      holder: { ...holder(OWN, 777), coreManaged: true },
      coreSessionOnPort: () => ({ role: "chat", pid: 777, modelId: "another-model" }),
      validateCoreSession: async () => { controller.abort(); return true; },
      stopCoreRole: unload,
    });
    await expect(reclaimManagedPort({ ...req, signal: controller.signal }, d)).rejects.toMatchObject({ name: "AbortError" });
    expect(unload).not.toHaveBeenCalled();
  });

  it.each(["chat", "embedding"] as const)("refuses Core %s adoption when the actual port holder differs", async role => {
    const d = deps({
      holder: holder(null, 888),
      coreSessionOnPort: () => ({ role, pid: 777, modelId: req.alias }),
    });
    expect(await reclaimManagedPort({ ...req, role, move: false }, d)).toMatchObject({ kind: "held" });
    expect(d.pidFiles).toEqual([]);
    expect(d.stopped).toEqual([]);
  });
  it("refuses an unverified Core start before adopting or unloading", async () => {
    const unload = vi.fn(async () => true);
    const d = deps({
      holder: { ...holder(OWN, 777), coreManaged: true },
      coreSessionOnPort: () => ({ role: "chat", pid: 777, modelId: req.alias }),
      validateCoreSession: async () => false,
      stopCoreRole: unload,
    });
    expect(await reclaimManagedPort({ ...req, move: false }, d)).toMatchObject({ kind: "held" });
    expect(d.pidFiles).toEqual([]);
    expect(unload).not.toHaveBeenCalled();
  });

  const embReq: ReclaimRequest = { ...req, role: "embedding", port: 19092, alias: "nomic-embed-text-v1.5", avoidPorts: [19091] };
  const coreHolder = (dir: string, pid = 777): PortHolder => ({
    pid,
    executable: `${dir}/core/versions/0.13.6/data/llamacpp/backends/b1/cpu/build/bin/llama-server`,
    atagDataDir: dir,
    coreManaged: true,
  });

  it("adopts the live Core embedding session on its port instead of moving it (the restart case)", async () => {
    const d = deps({
      open: new Set([19092]),
      holder: coreHolder(OWN),
      coreSessionOnPort: (dir, port) => (dir === OWN && port === 19092 ? { role: "embedding", pid: 777, modelId: "nomic-embed-text-v1.5" } : null),
    });
    expect(await reclaimManagedPort(embReq, d)).toEqual({ kind: "adopted", pid: 777 });
    expect(d.pidFiles).toEqual([[OWN, "embedding", 777]]);
    expect(d.stopped).toEqual([]);
  });

  it("unloads a Core session serving something else through Core, never by signal, and keeps the port", async () => {
    const open = new Set([19091]);
    const unloaded: string[] = [];
    const d = deps({
      open,
      holder: coreHolder(OWN),
      coreSessionOnPort: () => ({ role: "chat", pid: 777, modelId: "gemma-4-12b" }),
      stopCoreRole: async (_dir, role) => { unloaded.push(role); open.delete(19091); return true; },
    });
    const out = await reclaimManagedPort(req, d);
    expect(out).toMatchObject({ kind: "stopped", pid: 777 });
    expect(unloaded).toEqual(["chat"]);
    expect(d.stopped).toEqual([]);
  });

  it("restarts a crashed Core to reap the server it left on our port", async () => {
    const open = new Set([19091]);
    let recovered = 0;
    const d = deps({
      open,
      holder: coreHolder(OWN),
      recoverCore: async () => { recovered += 1; open.delete(19091); return true; },
    });
    expect(await reclaimManagedPort(req, d)).toMatchObject({ kind: "stopped", pid: 777 });
    expect(recovered).toBe(1);
    expect(d.stopped).toEqual([]);
  });

  it("never signals another data dir's Core server", async () => {
    const d = deps({ holder: coreHolder(QA) });
    expect(await reclaimManagedPort(req, d)).toMatchObject({ kind: "moved", port: 19093 });
    expect(d.stopped).toEqual([]);
  });
});

describe("isPortOpen", () => {
  const servers: Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(() => r(null)))));
    vi.unstubAllGlobals();
  });

  it("a bare TCP listener (no HTTP at all) is open; a closed port is not", async () => {
    // Accepts and hangs up: speaks no HTTP, but holds the port.
    const s = createServer((sock) => sock.destroy());
    servers.push(s);
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    const port = (s.address() as AddressInfo).port;
    expect(await isPortOpen(port)).toBe(true);
    await new Promise((r) => s.close(() => r(null)));
    servers.length = 0;
    expect(await isPortOpen(port)).toBe(false);
  });
});

describe("reclaimManagedPort with a LoRA adapter (ATO-1106)", () => {
  const served = async () => ["qwen-3.8-27b-uncensored"];

  it("adopts our own server launched with the adapter the launch wants", async () => {
    const d = deps({
      holder: holder(OWN, 61655),
      servedModels: served,
      launchedLoraAdapter: (dir, pid) => (dir === OWN && pid === 61655 ? "/a/style.gguf" : null),
    });
    expect(await reclaimManagedPort({ ...req, loraAdapter: "/a/style.gguf" }, d)).toEqual({ kind: "adopted", pid: 61655 });
    expect(d.stopped).toEqual([]);
  });

  it("restarts our own server of the same model when the adapter changed, was added or was removed", async () => {
    for (const [launched, wanted] of [
      ["/a/style.gguf", "/a/other.gguf"],
      ["/a/style.gguf", "/a/style.gguf:0.5"],
      [null, "/a/style.gguf"],
      ["/a/style.gguf", null],
    ] as const) {
      const d = deps({ holder: holder(OWN, 61655), servedModels: served, launchedLoraAdapter: () => launched });
      const out = await reclaimManagedPort({ ...req, loraAdapter: wanted }, d);
      expect(out).toMatchObject({ kind: "stopped", pid: 61655 });
      expect(describeReclaim(out, "chat server", 19091)).toContain("launched with another LoRA adapter");
      expect(d.stopped).toEqual([61655]);
    }
  });

  it("does not compare adapters when the request names none (the embedding daemon)", async () => {
    const d = deps({ holder: holder(OWN, 61655), servedModels: served, launchedLoraAdapter: () => "/a/style.gguf" });
    expect(await reclaimManagedPort(req, d)).toEqual({ kind: "adopted", pid: 61655 });
  });

  it("unloads Atomic Core's session of the same model through Core when the adapter changed", async () => {
    const open = new Set([19091]);
    const unloaded: string[] = [];
    const d = deps({
      open,
      holder: { ...holder(OWN, 777), coreManaged: true },
      coreSessionOnPort: () => ({ role: "chat", pid: 777, modelId: "qwen-3.8-27b-uncensored" }),
      stopCoreRole: async (_dir, role) => { unloaded.push(role); open.delete(19091); return true; },
      launchedLoraAdapter: () => null,
    });
    const out = await reclaimManagedPort({ ...req, loraAdapter: "/a/style.gguf" }, d);
    expect(out).toMatchObject({ kind: "stopped", pid: 777 });
    expect(unloaded).toEqual(["chat"]);
    expect(d.stopped).toEqual([]);
  });
});

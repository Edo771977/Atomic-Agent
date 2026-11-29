import { describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, rmSync, mkdirSync, writeFileSync, utimesSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findReusableServe, serveAcceptsKey, startLaunchServe } from "./launch-serve.js";
import type { ServeRecord } from "./serve-reaper.js";

const record = (over: Partial<ServeRecord> = {}): ServeRecord => ({
  pid: 4242,
  bootPpid: 1,
  daemon: false,
  host: "127.0.0.1",
  port: 41234,
  cwd: "/work",
  startedAt: "2026-11-27T00:00:00Z",
  pidStartTimeMs: 1000,
  ...over,
});

function healthFetch(body: Record<string, unknown>): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
}

describe("launch serve reuse (ATO-2172)", () => {
  it.each(["reused PID", "unknown identity", "other port owner", "unknown port owner", "legacy record"])("refuses %s even when health claims the recorded PID", async failure => {
    const saved = record();
    if (failure === "legacy record") delete (saved as { pidStartTimeMs?: number }).pidStartTimeMs;
    const serve = await findReusableServe("/state", "/work", {
      records: () => [saved], isAlive: () => true,
      readIdentity: async () => failure === "unknown identity" ? {} : { pidStartTimeMs: failure === "reused PID" ? 9000 : 1000 },
      portOwner: async () => failure === "unknown port owner" ? null : failure === "other port owner" ? 9999 : 4242,
      fetch: healthFetch({ runtime: "atomic-agent", pid: 4242, workingDir: "/work" }),
    });
    expect(serve).toBeNull();
  });
  it("keeps only ten launch logs, preserving the current log and unrelated entries", async () => {
    const state = mkdtempSync(join(tmpdir(), "launch-log-retention-"));
    const logs = join(state, "logs"); mkdirSync(logs);
    try {
      for (let n = 0; n < 12; n++) {
        const file = join(logs, `launch-serve-${41000 + n}.log`);
        writeFileSync(file, "old"); utimesSync(file, n + 1, n + 1);
      }
      writeFileSync(join(logs, "other.log"), "keep");
      mkdirSync(join(logs, "launch-serve-40000.log"));
      await startLaunchServe(state, state, { freePort: async () => 41000,
        spawn: (() => ({ pid: undefined, on() {}, unref() {} })) as never });
      expect(readdirSync(logs).filter(name => /^launch-serve-41\d+\.log$/.test(name))).toHaveLength(10);
      expect(existsSync(join(logs, "launch-serve-41000.log"))).toBe(true);
      expect(existsSync(join(logs, "launch-serve-41001.log"))).toBe(false);
      expect(existsSync(join(logs, "other.log"))).toBe(true);
      expect(existsSync(join(logs, "launch-serve-40000.log"))).toBe(true);
    } finally { rmSync(state, { recursive: true, force: true }); }
  });
  it("reuses a live serve in the same folder", async () => {
    const serve = await findReusableServe("/state", "/work", {
      records: () => [record()],
      isAlive: () => true,
      readIdentity: async () => ({ pidStartTimeMs: 1000 }), portOwner: async () => 4242,
      fetch: healthFetch({ runtime: "atomic-agent", pid: 4242, workingDir: "/work" }),
    });
    expect(serve).toEqual({ baseUrl: "http://127.0.0.1:41234", port: 41234, pid: 4242, started: false, identity: { pidStartTimeMs: 1000 } });
  });

  it("skips a serve working in another folder", async () => {
    const serve = await findReusableServe("/state", "/work", {
      records: () => [record()],
      isAlive: () => true,
      readIdentity: async () => ({ pidStartTimeMs: 1000 }), portOwner: async () => 4242,
      fetch: healthFetch({ runtime: "atomic-agent", pid: 4242, workingDir: "/elsewhere" }),
    });
    expect(serve).toBeNull();
  });

  it("skips a record whose port answers with another pid (pid reuse)", async () => {
    const serve = await findReusableServe("/state", "/work", {
      records: () => [record()],
      isAlive: () => true,
      readIdentity: async () => ({ pidStartTimeMs: 1000 }), portOwner: async () => 4242,
      fetch: healthFetch({ runtime: "atomic-agent", pid: 9999, workingDir: "/work" }),
    });
    expect(serve).toBeNull();
  });

  it("skips dead and non-loopback records without probing them", async () => {
    let probed = 0;
    const fetchImpl = (async () => {
      probed++;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const serve = await findReusableServe("/state", "/work", {
      records: () => [record({ pid: 1 }), record({ pid: 2, host: "192.168.1.5" })],
      isAlive: (pid) => pid !== 1,
      fetch: fetchImpl,
    });
    expect(serve).toBeNull();
    expect(probed).toBe(0);
  });

  it("serveAcceptsKey is false on 401 and true on 200", async () => {
    const status = (s: number) => (async () => new Response('{"httpLaunchTokens":1}', { status: s })) as unknown as typeof fetch;
    expect(await serveAcceptsKey("http://127.0.0.1:1", "k", status(401))).toBe(false);
    expect(await serveAcceptsKey("http://127.0.0.1:1", "k", status(200))).toBe(true);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropNonEnginePid, inspectEnginePidStop, judgeEnginePid } from "./engine-pid-identity.js";

const dirs: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const expected = { pid: 4242, pidStartTimeMs: 1_700_000_000_000, pidExecutable: "/owned/backend/llama-server" };
const deps = (current: Partial<typeof expected> = {}, platform: NodeJS.Platform = "linux") => ({
  platform, selfPid: 1, parentPid: 2, record: expected,
  readIdentity: async () => ({ ...expected, ...current }),
  readImage: async () => current.pidExecutable ?? expected.pidExecutable,
});

describe("registered engine identity, beyond its process name", () => {
  const stable = { pid: 42000, pidStartId: "same-boot:1234", pidStartTimeMs: 100000, pidExecutable: "/tmp/backend/llama-server" };
  const stableDeps = (current: Partial<typeof stable> = {}) => ({
    platform: "linux" as const, selfPid: 1, parentPid: 2, record: stable,
    readIdentity: async () => ({ ...stable, ...current }),
  });
  it.each([-1000, 1000])("keeps Linux boot/ticks identity authoritative across a wall-clock jump of %s ms", async delta => {
    expect(await judgeEnginePid(stable.pid, stableDeps({ pidStartTimeMs: stable.pidStartTimeMs + delta }))).toEqual({ signal: true });
  });
  it.each([-1000, 1000])("retains both records when only the derived Linux wall time jumps by %s ms", async delta => {
    const dir = mkdtempSync(join(tmpdir(), "w43-linux-clock-")); dirs.push(dir);
    const pidPath = join(dir, "llama-server.pid");
    writeFileSync(pidPath, String(stable.pid)); writeFileSync(`${pidPath}.identity.json`, JSON.stringify(stable));
    const check = await inspectEnginePidStop(stable.pid, pidPath, join(dir, "log"), stableDeps({ pidStartTimeMs: stable.pidStartTimeMs + delta }));
    expect({ check, pid: existsSync(pidPath), identity: existsSync(`${pidPath}.identity.json`) })
      .toEqual({ check: { allowed: true }, pid: true, identity: true });
  });
  it.each(["same-boot:1235", "other-boot:1234"])("rejects a divergent Linux start ID even with coincident wall time: %s", async pidStartId => {
    expect(await judgeEnginePid(stable.pid, stableDeps({ pidStartId }))).toMatchObject({ signal: false, why: "different" });
  });
  it("discards a divergent start ID with coincident times without authorizing a signal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "w43-linux-reused-")); dirs.push(dir);
    const pidPath = join(dir, "llama-server.pid");
    writeFileSync(pidPath, String(stable.pid)); writeFileSync(`${pidPath}.identity.json`, JSON.stringify(stable));
    expect(await inspectEnginePidStop(stable.pid, pidPath, join(dir, "log"), stableDeps({ pidStartId: "other-boot:1234" })))
      .toMatchObject({ allowed: false, discarded: true, verdict: { signal: false, why: "different" } });
    expect(existsSync(pidPath)).toBe(false); expect(existsSync(`${pidPath}.identity.json`)).toBe(false);
  });
  it("keeps self, parent and non-engine image guards before a matching Linux start ID", async () => {
    expect(await judgeEnginePid(stable.pid, { ...stableDeps(), selfPid: stable.pid })).toMatchObject({ signal: false, why: "self" });
    expect(await judgeEnginePid(stable.pid, { ...stableDeps(), parentPid: stable.pid })).toMatchObject({ signal: false, why: "parent" });
    expect(await judgeEnginePid(stable.pid, stableDeps({ pidExecutable: "/usr/bin/sleep" }))).toMatchObject({ signal: false, why: "not-engine" });
  });
  it.each([-11, -10, 0, 10, 11])("preserves the Linux wall-time fallback when start IDs are absent: %s ms", async delta => {
    const record = { ...stable, pidStartId: undefined };
    const result = await judgeEnginePid(stable.pid, { ...stableDeps(), record,
      readIdentity: async () => ({ ...record, pidStartTimeMs: record.pidStartTimeMs + delta }) });
    expect(result).toMatchObject(Math.abs(delta) <= 10 ? { signal: true } : { signal: false, why: "different" });
  });
  it.each(["record", "current"])("keeps identity unknown when a start ID is missing only from %s", async missing => {
    const record = missing === "record" ? { ...stable, pidStartId: undefined } : stable;
    const current = missing === "current" ? { ...stable, pidStartId: undefined } : stable;
    expect(await judgeEnginePid(stable.pid, { ...stableDeps(), record, readIdentity: async () => current }))
      .toMatchObject({ signal: false, why: "unknown" });
  });
  it.each(["win32", "linux"] as const)("%s: same identity permits signalling; reused or unreadable identity never does", async platform => {
    expect((await judgeEnginePid(4242, deps({}, platform))).signal).toBe(true);
    expect((await judgeEnginePid(4242, deps({ pidStartTimeMs: expected.pidStartTimeMs + 2000 }, platform))).signal).toBe(false);
    expect((await judgeEnginePid(4242, deps({ pidExecutable: "/foreign/backend/llama-server" }, platform))).signal).toBe(true);
    expect((await judgeEnginePid(4242, { ...deps({}, platform), readIdentity: async () => ({}) })).signal).toBe(false);
    expect((await judgeEnginePid(4242, { ...deps({}, platform), record: undefined })).signal).toBe(false);
  });

  it("keeps the same start identity after the executable is deleted or moved", async () => {
    for (const image of ["/owned/backend/llama-server (deleted)", "/owned/backend.old/llama-server"]) {
      expect((await judgeEnginePid(4242, deps({ pidExecutable: image }))).signal).toBe(true);
    }
    expect((await judgeEnginePid(4242, deps({ pidExecutable: "/usr/bin/sleep" }))).signal).toBe(false);
  });

  it.each(["/owned/backend/llama-server (deleted)", "/owned/backend.old/llama-server"])("retains unknown start identity for a relocated image: %s", async image => {
    const dir = mkdtempSync(join(tmpdir(), "w43-relocated-unknown-")); dirs.push(dir);
    const pidPath = join(dir, "llama-server.pid");
    writeFileSync(pidPath, "4242");
    writeFileSync(`${pidPath}.identity.json`, JSON.stringify(expected));
    const unknownStart = { ...deps(), readIdentity: async () => ({ pidExecutable: image }) };
    expect(await judgeEnginePid(4242, unknownStart)).toMatchObject({ signal: false, why: "unknown" });
    await dropNonEnginePid(4242, pidPath, join(dir, "log"), unknownStart);
    expect(existsSync(pidPath)).toBe(true);
    expect(existsSync(`${pidPath}.identity.json`)).toBe(true);
  });
  it("discards a reused live PID record without authorizing a signal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "w43-identity-")); dirs.push(dir);
    const pidPath = join(dir, "llama-server.pid");
    writeFileSync(pidPath, "4242");
    writeFileSync(`${pidPath}.identity.json`, JSON.stringify(expected));
    expect(await dropNonEnginePid(4242, pidPath, join(dir, "log"), deps({ pidStartTimeMs: expected.pidStartTimeMs + 2000 }))).toBe(true);
    expect(existsSync(pidPath)).toBe(false);
    expect(existsSync(`${pidPath}.identity.json`)).toBe(false);
  });

  it("keeps unknown identity bounded by the existing ten-minute ceiling without signalling", async () => {
    const dir = mkdtempSync(join(tmpdir(), "w43-unknown-")); dirs.push(dir);
    const pidPath = join(dir, "llama-server.pid");
    writeFileSync(pidPath, "4242");
    const unknown = { ...deps(), readIdentity: async () => ({}) };
    expect(await dropNonEnginePid(4242, pidPath, join(dir, "log"), unknown)).toBe(true);
    expect(existsSync(pidPath)).toBe(true);
    const old = new Date(Date.now() - 601_000);
    utimesSync(pidPath, old, old);
    expect(await dropNonEnginePid(4242, pidPath, join(dir, "log"), unknown)).toBe(true);
    expect(existsSync(pidPath)).toBe(false);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropNonEnginePid, judgeEnginePid } from "./engine-pid-identity.js";

const dirs: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const expected = { pid: 4242, pidStartTimeMs: 1_700_000_000_000, pidExecutable: "/owned/backend/llama-server" };
const deps = (current: Partial<typeof expected> = {}, platform: NodeJS.Platform = "linux") => ({
  platform, selfPid: 1, parentPid: 2, record: expected,
  readIdentity: async () => ({ ...expected, ...current }),
  readImage: async () => current.pidExecutable ?? expected.pidExecutable,
});

describe("registered engine identity, beyond its process name", () => {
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

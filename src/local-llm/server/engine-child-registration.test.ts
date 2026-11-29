import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const probe = vi.hoisted(() => ({ start: vi.fn(), image: vi.fn() }));
vi.mock("../core/core-process-identity.js", async original => ({ ...await original<typeof import("../core/core-process-identity.js")>(), readCoreProcessIdentityAsync: probe.start }));
vi.mock("./port-holder.js", async original => ({ ...await original<typeof import("./port-holder.js")>(), readExecutablePath: probe.image }));
vi.mock("./windows-engine-identity.js", () => ({ readWindowsEngineIdentity: async () => ({ ...await probe.start(), ...(await probe.image() ? { pidExecutable: await probe.image() } : {}) }) }));
import { recordEnginePid, readRecordedEnginePid, judgeEnginePid } from "./engine-pid-identity.js";
const dirs: string[] = [];
afterEach(() => { vi.clearAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function path() { const dir = mkdtempSync(join(tmpdir(), "child-registration-")); dirs.push(dir); return join(dir, "llama-server.pid"); }
describe("registration of a child we just spawned", () => {
  it("records its start identity even when the image cannot be read", async () => {
    probe.start.mockResolvedValue({ pidStartTimeMs: 1700000000000 }); probe.image.mockResolvedValue(null);
    const file = path(); await recordEnginePid(file, 4242, "/owned/backend/llama-server");
    expect(readRecordedEnginePid(file)).toMatchObject({ pid: 4242, pidStartTimeMs: 1700000000000 });
  });
  it("keeps tracking when a bounded PowerShell probe times out, without permitting a kill", async () => {
    probe.start.mockResolvedValue({}); probe.image.mockResolvedValue(null);
    const file = path(); await recordEnginePid(file, 4242, "/owned/backend/llama-server");
    const record = readRecordedEnginePid(file);
    expect(record?.pid).toBe(4242);
    expect((await judgeEnginePid(4242, { record, readIdentity: async () => ({}) })).signal).toBe(false);
  });
});

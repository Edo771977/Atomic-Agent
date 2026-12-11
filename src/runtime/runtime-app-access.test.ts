import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, symlinkSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeShortPath } from "../../test/helpers/windows-short-path.js";
import { getConfig, resetConfigCache } from "../config/index.js";
import { ApprovalGate, type ApprovalRequest } from "../approval/approval-gate.js";
import { runtimeAppAccess } from "./runtime-app-access.js";
import { buildAppTools, createAppUiOpener } from "../tools/app/app-tools.js";
let root: string, project: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "runtime apps città ")); project = join(root, "nested project"); mkdirSync(project); vi.stubEnv("ATOMIC_AGENT_STATE_DIR", join(root, "state with spaces")); resetConfigCache(); });
afterEach(async () => { vi.unstubAllEnvs(); resetConfigCache(); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
function fixture() {
  const config = getConfig(); config.tools.apps = { enabled: true }; config.memory.notes.enabled = true;
  let deny = false; const requests: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: !deny, grant: "category" }); } });
  const deps = runtimeAppAccess(config, { approvals: gate, approvalRequired: true });
  const close = vi.fn(async () => {}); deps.platform = () => "linux"; deps.executablePath = () => "/inert/chromium";
  deps.render = vi.fn(async () => ({ preview: async () => Buffer.from([255, 216, 255, 0]), close }));
  const ctx = { sessionId: "runtime-apps", workingDir: project, stepIndex: 0, signal: new AbortController().signal };
  return { config, deps, ctx, gate, requests, deny: (value: boolean) => { deny = value; }, tools: buildAppTools(deps) };
}
const args = { id: "ordinary", name: "Ordinary city", html: "<p>Rome</p>" };
it("asks one-shot outside-read admission for each operation and ordinary UI bytes use the real reader/writer", async () => {
  const f = fixture(); const bytes = readFileSync(f.config.paths.userConfigFile);
  await f.tools.find(t => t.name === "app.create")!.run(args, f.ctx); await f.tools.find(t => t.name === "app.list")!.run({}, f.ctx);
  expect(f.requests.filter(r => r.category === "fs_read_outside")).toHaveLength(2); expect(f.requests.every(r => r.oneShot)).toBe(true);
  const result = await createAppUiOpener(f.deps)(args.id, f.ctx); expect(result.mimeType).toBe("image/jpeg");
  expect(f.requests.at(-1)).toMatchObject({ category: "trust_config", tool: "app.open", oneShot: true }); expect(f.deps.render).toHaveBeenCalledOnce();
  expect(readFileSync(f.config.paths.userConfigFile)).toEqual(bytes);
});
it("keeps outside-read Deny binding with smart low, then admits a fresh human decision", async () => {
  const f = fixture(), list = f.tools.find(t => t.name === "app.list")!; f.deny(true); await expect(list.run({}, f.ctx)).rejects.toThrow();
  f.deny(false); f.gate.setRiskReviewer({ enabled: () => true, review: async () => ({ risk: "low", reason: "inert" }) }); await expect(list.run({}, f.ctx)).rejects.toThrow(); expect(f.requests).toHaveLength(1);
  expect(existsSync(join(f.config.paths.stateDir, "apps"))).toBe(false); f.gate.clearSessionGrants(f.ctx.sessionId); expect((await list.run({}, f.ctx)).status).toBe("ok");
});
it("live disable and incognito refuse before state admission while ordinary enabled use works", async () => {
  const f = fixture(), create = f.tools.find(t => t.name === "app.create")!; f.config.tools.apps = { enabled: false };
  await expect(create.run(args, f.ctx)).rejects.toThrow(/disabled/); expect(f.requests).toEqual([]);
  f.config.tools.apps = { enabled: true }; await expect(create.run(args, { ...f.ctx, incognito: true })).rejects.toThrow(); expect(f.requests).toEqual([]);
  f.config.memory.notes.enabled = false; await expect(create.run(args, f.ctx)).rejects.toThrow(/memory/); expect(f.requests).toEqual([]);
  f.config.memory.notes.enabled = true; expect((await create.run(args, f.ctx)).status).toBe("ok");
});
it("accepts real internal aliases, spaces and native Windows 8.3/non-C store spelling", async () => {
  const f = fixture(), alias = join(root, "project alias"); symlinkSync(project, alias, process.platform === "win32" ? "junction" : "dir"); f.ctx.workingDir = alias;
  expect((await f.tools.find(t => t.name === "app.create")!.run(args, f.ctx)).status).toBe("ok");
  if (process.platform === "win32") {
    const short = nativeShortPath(f.config.paths.stateDir); expect(short).toMatch(/~/); f.config.paths.stateDir = short;
    expect((await buildAppTools(runtimeAppAccess(f.config, { approvals: f.gate, approvalRequired: true })).find(t => t.name === "app.read")!.run({ id: "ordinary" }, f.ctx)).status).toBe("ok");
    const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(d => !existsSync(d + "\\")); expect(drive).toBeDefined(); execFileSync("subst", [drive!, root]);
    try { f.config.paths.stateDir = drive! + "\\state with spaces"; expect((await buildAppTools(runtimeAppAccess(f.config, { approvals: f.gate, approvalRequired: true })).find(t => t.name === "app.read")!.run({ id: "ordinary" }, f.ctx)).status).toBe("ok"); }
    finally { execFileSync("subst", [drive!, "/d"]); }
  }
});

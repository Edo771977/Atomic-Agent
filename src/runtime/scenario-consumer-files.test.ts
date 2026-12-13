/** Executed only with ATOMIC_AGENT_SCENARIO_REPLAY_FS=1; fixture files only. */
import { expect, it } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, realpathSync, writeFileSync, symlinkSync, renameSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createScenarioConsumer, type ScenarioConsumerDependencies } from "./scenario-consumer.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import type { ToolContext } from "../tools/tool-registry.js";
it.runIf(process.env.ATOMIC_AGENT_SCENARIO_REPLAY_FS === "1")("native file admission, links, short/other-drive paths and session-only trust", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario files città "))), project = join(root, "Project with spaces città", "subproject"), state = join(root, "state"), outside = join(root, "outside");
  mkdirSync(project, { recursive: true }); mkdirSync(state); mkdirSync(outside);
  const raw = JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-13T00:00:00.000Z", params: [], steps: [{ kind: "navigate", url: "http://127.0.0.1:1234/" }] });
  const file = join(project, "flow città.json"), ordinary = () => writeFileSync(file, raw);
  const ctx: ToolContext = { sessionId: "ordinary", workingDir: project, stepIndex: 0, signal: new AbortController().signal };
  const gate = new ApprovalGate({ level: 1, emit: request => gate.resolve({ approvalId: request.approvalId, approved: true }) });
  const deps: ScenarioConsumerDependencies = { enabled: () => true, browserEnabled: () => true, stateDir: () => state, readRoots: () => [root], protectedInputs: () => [], memoryEnabled: () => true,
    checkRead: async () => null, approval: { approvalRequired: true, approvals: gate }, backend: () => { throw Error("No browser for store commands"); }, policy: () => ({ allowedDomains: [], blockedDomains: [] }), dispatchGuard: () => null, onDispatch: () => {}, onUntrustedOutput: () => {}, maskOutput: value => value };
  const ui = { present: () => {}, requestParameter: async () => null }, consumer = createScenarioConsumer(deps);
  const command = (text: string, context = ctx) => consumer.execute(text, context, ui);
  try {
    ordinary(); expect((await command('save "flow città.json"')).ok).toBe(true);
    expect((await command("trust ordinary")).ok).toBe(true); expect((await command("list")).text).toContain("trusted in this session");
    expect((await command("list", { ...ctx, sessionId: "another" })).text).toContain("not trusted");
    expect((await createScenarioConsumer(deps).execute("list", ctx, ui)).text).toContain("not trusted");
    ordinary(); expect((await command('save "flow città.json"')).ok).toBe(true); expect((await command("list")).text).toContain("not trusted");
    writeFileSync(join(outside, "flow.json"), raw); expect((await command(`save "${join(outside, "flow.json")}"`)).ok).toBe(false);
    symlinkSync(outside, join(project, "escape"), process.platform === "win32" ? "junction" : "dir"); expect((await command('save "escape/flow.json"')).ok).toBe(false);
    mkdirSync(join(project, "ordinary")); writeFileSync(join(project, "ordinary", "flow.json"), raw);
    symlinkSync(join(project, "ordinary"), join(project, "alias"), process.platform === "win32" ? "junction" : "dir"); expect((await command('save "alias/flow.json"')).ok).toBe(true);
    deps.protectedInputs = () => [file]; expect((await command('save "flow città.json"')).ok).toBe(false); deps.protectedInputs = () => [];
    for (const kind of ["replace", "grow"]) {
      ordinary(); let changed = false;
      deps.checkRead = async (_tool, args) => { if (!changed && args.path === file) { changed = true; if (kind === "replace") { renameSync(file, file + ".original"); ordinary(); } else writeFileSync(file, raw + " "); } return null; };
      expect((await command('save "flow città.json"')).ok).toBe(false);
    }
    deps.checkRead = async () => null; ordinary(); expect((await command('save "flow città.json"')).ok).toBe(true);
    if (process.platform === "win32") {
      const script = join(root, "short.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
      const short = execFileSync("cscript.exe", ["//Nologo", script, project], { encoding: "utf8", windowsHide: true }).trim();
      expect(short).toContain("~");
      expect((await command(`save "${join(short, "flow città.json")}"`)).ok).toBe(true);
      const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
      execFileSync("subst", [drive!, project], { windowsHide: true });
      try { expect((await command('save "flow città.json"', { ...ctx, workingDir: drive! + "\\" })).ok).toBe(true); } finally { execFileSync("subst", [drive!, "/d"], { windowsHide: true }); }
    }
    expect(JSON.parse(readFileSync(join(state, "scenarios", "store.json"), "utf8")).scenarios[0].name).toBe("ordinary");
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
}, 30000);

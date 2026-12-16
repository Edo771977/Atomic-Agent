import { maskSecrets } from "../error-reporting/secret-detector.js";
import { approvalRequestPayload } from "../sidecar/approval-payload.js";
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

it.runIf(process.env.ATOMIC_AGENT_SCENARIO_REPLAY_FS === "1").each(Array.from({ length: 20 }, (_, i) => i + 1))(
  "native export round %i with exclusive creation, links and fresh trust", async round => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario files città "))), project = join(root, "Project with spaces città", "subproject"), state = join(root, "state"), outside = join(root, "outside");
  mkdirSync(project, { recursive: true }); mkdirSync(state); mkdirSync(outside);
  const raw = JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-13T00:00:00.000Z", params: [{ name: "private", secret: true }], steps: [
    { kind: "type", target: { role: "textbox", name: "Password" }, param: "private" },
    { kind: "check", target: { role: "checkbox", name: "Salvato" }, state: "checked" }] });
  const file = join(project, "flow città.json"), ordinary = () => writeFileSync(file, raw);
  const ctx: ToolContext = { sessionId: "ordinary", workingDir: project, stepIndex: 0, signal: new AbortController().signal };
  const sentinel = "ExportSentinel92631238", sinks: unknown[] = [];
  const requests: string[] = []; let denyTrust = false;
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request.tool); sinks.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: !(denyTrust && request.tool === "scenario.trust") }); } });
  const deps: ScenarioConsumerDependencies = { enabled: () => true, browserEnabled: () => true, stateDir: () => state, readRoots: () => [root], protectedInputs: () => [], memoryEnabled: () => true,
    checkRead: async () => null, approval: { approvalRequired: true, approvals: gate }, backend: () => ({ scenarioReplayAllowed: () => true }) as never, policy: () => ({ allowedDomains: [], blockedDomains: [] }), dispatchGuard: () => null, onDispatch: () => {}, onUntrustedOutput: () => {}, maskOutput: value => maskSecrets(value) };
  const ui = { present: (text: string) => sinks.push(text), requestParameter: async () => sentinel }, consumer = createScenarioConsumer(deps);
  const command = (text: string, context = ctx) => consumer.execute(text, context, ui);
  try {
    ordinary();
    const saved = await command('save "flow città.json"');
    expect(saved.ok, saved.text).toBe(true);
    const digest = saved.text.match(/[0-9a-f]{64}/)?.[0];
    expect(digest).toBeDefined();
    expect((await command("trust ordinary")).ok).toBe(true);
    const sub = join(project, "sub folder"), destination = join(sub, "città.json");
    mkdirSync(sub);
    const type = process.platform === "win32" ? "junction" : "dir";
    symlinkSync(sub, join(project, "alias"), type);
    symlinkSync(outside, join(project, "escape"), type);
    const exportCommand = 'export ordinary "alias/città.json"';
    const result = await command(exportCommand);
    expect(result.ok, result.text).toBe(true); expect(result.text).toContain(digest!);
    const bytes = readFileSync(destination);
    expect(JSON.parse(bytes.toString())).toEqual(JSON.parse(raw));
    expect((await import("node:crypto")).createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    for (const name of ["flow~1.json", "report~final.json"]) {
      expect((await command('  export ordinary "alias/' + name + '"  ')).ok).toBe(true);
      expect(readFileSync(join(sub, name))).toEqual(bytes);
    }
    const previous = requests.length;
    expect((await command(exportCommand)).text).toMatch(/exists/i);
    expect(readFileSync(destination)).toEqual(bytes);
    expect((await command('export ordinary "escape/città.json"')).ok).toBe(false);
    expect(existsSync(join(outside, "città.json"))).toBe(false);
    expect(requests.length).toBe(previous);
    const fresh = { ...ctx, sessionId: "fresh" };
    const again = await command('save "alias/città.json"', fresh);
    expect(again.ok).toBe(true); expect(again.text).toContain(digest!);
    expect((await command("list", fresh)).text).toContain("not trusted");
    denyTrust = true;
    expect((await command("replay ordinary", fresh)).ok).toBe(false);
    expect(requests.at(-1)).toBe("scenario.trust");
    expect(JSON.stringify({ sinks, result, again, bytes: bytes.toString() })).not.toContain(sentinel);
    console.info("EXPORT_ROUND", round, digest, again.text.match(/[0-9a-f]{64}/)?.[0], type);
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});

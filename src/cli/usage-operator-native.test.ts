import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ApprovalGate } from "../approval/approval-gate.js";
import { createToolExecution, runInToolExecution } from "../approval/tool-execution-context.js";
import { spawnAttestedCommand } from "../sandbox/spawn-attested-command.js";
import { spawnToolRunner } from "../sandbox/tool-runner.js";
import { writeToolRunnerRecord } from "../sandbox/tool-runner-registry.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture(consent = false, indeterminateRefresh = false, discoveryFault?: "admission" | "refresh", recordFault?: "admission" | "refresh", diagnoseOperator = false) {
  const root = mkdtempSync(join(tmpdir(), "usage-operator-os-")); roots.push(root);
  const discoveryDir = join(root, "discovery");
  const registry = new URL("../sandbox/tool-runner-registry.ts", import.meta.url).href;
  const access = new URL("../sandbox/usage-operator-context.ts", import.meta.url).href;
  const cli = new URL("./usage-command.ts", import.meta.url).href;
  const tui = new URL("../tui/commands/usage-history-command.ts", import.meta.url).href;
  const boundary = new URL("./runtime-tool-boundary.ts", import.meta.url).href;
  const identity = new URL("../sandbox/tool-process-identity.ts", import.meta.url).href;
  const job = new URL("../sandbox/tool-windows-job.ts", import.meta.url).href;
  const diagnosticsHelper = new URL("./usage-fixture-diagnostics.ts", import.meta.url).href;
  const proveContainment = discoveryFault === "admission" || recordFault === "admission";
  // Only discovery location is isolated. The records, process table, ACL,
  // ancestry/group and Windows Job checks remain the actual #351 machinery.
  // Positive-case diagnostics record only fixed categories from the same
  // checks, never probe errors, process identifiers, paths or record values.
  const wrapper = `import {findToolRunner as real,ownerOnlyPath} from ${JSON.stringify(registry)};
    import {isProcessInToolJob} from ${JSON.stringify(job)};
    import {registryFailureLabels} from ${JSON.stringify(diagnosticsHelper)};
    export const findToolRunner=options=>{
      const diagnostics=globalThis.usageFixtureDiagnostics;
      const note=label=>diagnostics?.add(label);
      const traced=diagnostics?{
        ownerOnly:(path,directory)=>{
          const label=directory?'directory-acl-unavailable':'record-acl-unavailable';
          try { const allowed=ownerOnlyPath(path,directory); if(!allowed)note(label); return allowed; }
          catch(error) { note(label); throw error; }
        },
        isInJob:(pid,name)=>{
          try { return isProcessInToolJob(pid,name); }
          catch(error) { note('job-probe-unavailable'); throw error; }
        },
      }:{};
      try {
        const runner=real({...options,...traced,registryDirs:[${JSON.stringify(discoveryDir)}]});
        if(runner)note('registered-runner');
        return runner;
      } catch(error) {
        if(diagnostics) {
          try { for(const label of registryFailureLabels(error,options.table,process.pid,process.platform)) note(label); }
          catch { note('registry-indeterminate'); note('diagnostics-unavailable'); }
        }
        throw error;
      }
    };`;
  const tracedProbe = `import {readProcessTable as real} from ${JSON.stringify(identity)};
    export const readProcessTable=()=>{
      if(globalThis.usageFixtureProbeFailed)throw Error('injected OS probe failure');
      const diagnostics=globalThis.usageFixtureDiagnostics;
      try {
        const table=real(),own=table.get(process.pid),idle=table.get(0);
        if(!own?.startTime||own.pid!==process.pid)diagnostics?.add('caller-identity-unavailable');
        if(process.platform==='win32'&&idle?.pid===0&&idle.ppid===0)diagnostics?.add('windows-idle-row-present');
        return table;
      } catch(error) { diagnostics?.add('process-snapshot-unavailable'); throw error; }
    };`;
  const faultyDiscovery = `import * as fs from 'node:fs';export const {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,writeFileSync}=fs;export const readdirSync=(path,...args)=>{if(path===${JSON.stringify(discoveryDir)}&&globalThis.usageFixtureDiscoveryFailed){globalThis.usageFixtureDiscoveryFailures=(globalThis.usageFixtureDiscoveryFailures??0)+1;const e=Error('injected discovery EACCES');e.code='EACCES';throw e;}return fs.readdirSync(path,...args)};`;
  const faultyRecord = `import * as fs from 'node:fs';export const {closeSync,constants,fstatSync,lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync}=fs;export const openSync=(path,...args)=>{if(String(path).endsWith('.json')&&globalThis.usageFixtureRecordFailed){globalThis.usageFixtureRecordFailures=(globalThis.usageFixtureRecordFailures??0)+1;const e=Error('injected record EACCES');e.code='EACCES';throw e;}return fs.openSync(path,...args)};`;
  const code = `import {registerHooks} from 'node:module';import {existsSync} from 'node:fs';
    ${diagnoseOperator ? 'globalThis.usageFixtureDiagnostics=new Set();' : ''}
    registerHooks({resolve(s,c,next){if(c.parentURL?.includes('/usage-operator-context.')){if(s.endsWith('/tool-runner-registry.js'))return {url:${JSON.stringify("data:text/javascript," + encodeURIComponent(wrapper))},shortCircuit:true};${indeterminateRefresh || diagnoseOperator ? `if(s.endsWith('/tool-process-identity.js'))return {url:${JSON.stringify("data:text/javascript," + encodeURIComponent(tracedProbe))},shortCircuit:true};` : ""}}${discoveryFault || recordFault ? `if(c.parentURL===${JSON.stringify(registry)}&&s==='node:fs')return {url:${JSON.stringify("data:text/javascript," + encodeURIComponent(recordFault ? faultyRecord : faultyDiscovery))},shortCircuit:true};` : ""}return next(s,c)}});
    ${consent ? `const gate=await import(${JSON.stringify(boundary)});if(await gate.enforceCliToolBoundary(['config','set','inert','fixture'],{registryDirs:[${JSON.stringify(discoveryDir)}]})!==undefined)throw Error('consent refused');` : ""}
    for(const k of Object.keys(process.env))if(k.toUpperCase()==='ATOMIC_AGENT_TOOL_CHILD')delete process.env[k];
    ${proveContainment ? `const fs=await import('node:fs'),{readProcessTable}=await import(${JSON.stringify(identity)}),{isProcessInToolJob}=await import(${JSON.stringify(job)});
    const table=readProcessTable(),records=fs.readdirSync(${JSON.stringify(discoveryDir)}).filter(n=>/^[a-f0-9]{32}\\.json$/.test(n)).map(n=>JSON.parse(fs.readFileSync(${JSON.stringify(discoveryDir)}+'/'+n,'utf8')));
    const ancestors=new Set();let own=table.get(process.pid);for(let n=0;own&&n<128&&!ancestors.has(own.pid);n++){ancestors.add(own.pid);own=table.get(own.ppid)}
    const verifiedContainment=records.some(r=>table.get(r.pid)?.startTime===r.startTime&&(process.platform==='win32'?r.job&&isProcessInToolJob(process.pid,r.job):ancestors.has(r.pid)));
    globalThis.${recordFault ? "usageFixtureRecordFailed" : "usageFixtureDiscoveryFailed"}=true;` : ""}
    const accessUrl=${JSON.stringify(access)};
    const operatorContext=existsSync(new URL(accessUrl))?(await import(accessUrl)).captureUsageOperatorContext():undefined;
    ${discoveryFault === "refresh" || recordFault === "refresh" ? `const initiallyAdmitted=(await import(accessUrl)).canReadGlobalUsage(operatorContext);globalThis.${recordFault ? "usageFixtureRecordFailed" : "usageFixtureDiscoveryFailed"}=true;` : ""}
    ${indeterminateRefresh ? "globalThis.usageFixtureProbeFailed=true;" : ""}
    const c=await import(${JSON.stringify(cli)}),t=await import(${JSON.stringify(tui)});
    let reads=0;const deps={operatorContext,readHistory:()=>{reads++;return {version:2,days:{}}},providers:()=>{reads++;return {providers:[]}},today:()=>{reads++;return '2026-12-01'}};
    const codes=[],messages=[];for(let i=0;i<2;i++){codes.push(await c.usageCommand(['--all','--json'],{...deps,write:()=>{},writeErr:()=>{}}));t.runUsageHistoryCommand('--all --json',a=>messages.push(a.text),deps)}
    console.log(JSON.stringify({reads,codes,denied:messages.every(s=>s.includes('operator-only'))${discoveryFault ? ",discoveryFailures:globalThis.usageFixtureDiscoveryFailures??0" : ""}${recordFault ? ",recordFailures:globalThis.usageFixtureRecordFailures??0" : ""}${proveContainment ? ",verifiedContainment,markerPresent:Object.keys(process.env).some(k=>k.toUpperCase()==='ATOMIC_AGENT_TOOL_CHILD')" : ""}${discoveryFault === "refresh" || recordFault === "refresh" ? ",initiallyAdmitted" : ""}${diagnoseOperator ? ",diagnostics:[...globalThis.usageFixtureDiagnostics]" : ""}}));`;
  return { root, discoveryDir, args: ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code] };
}
const operatorFixture = (recordFault?: "refresh") => fixture(false, false, undefined, recordFault, true);

function collect(child: ChildProcess, endInput = true) {
  let stdout = "", stderr = "";
  child.stdout!.on("data", bytes => { stdout += bytes; }); child.stderr!.on("data", bytes => { stderr += bytes; });
  if (endInput) child.stdin?.end();
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    child.on("error", reject); child.on("close", code => resolve({ code, stdout, stderr }));
  });
}
async function unrelatedOperator(f: ReturnType<typeof fixture>) {
  const holder = spawnToolRunner(process.execPath, ["-e", "console.log('ready');process.stdin.resume()"],
    { cwd: f.root, env: {}, stateDir: f.root, discoveryDir: f.discoveryDir });
  const held = collect(holder, false);
  try {
    await new Promise<void>((resolve, reject) => { const timer = setTimeout(() => reject(new Error("runner not ready")), 15_000);
      holder.stdout!.on("data", bytes => { if (String(bytes).includes("ready")) { clearTimeout(timer); resolve(); } }); holder.once("error", reject); });
    return await collect(spawn(process.execPath, f.args, { cwd: f.root, env: {}, windowsHide: true }));
  } finally { holder.stdin?.end(); await held; }
}
it("admits an unrelated real operator while another OS runner is live", async () => {
  const result = await unrelatedOperator(operatorFixture());
  expect(result.code, "operator-fixture-process-error").toBe(0);
  const { diagnostics, ...payload } = JSON.parse(result.stdout.trim());
  expect(payload, diagnostics.join(", ")).toEqual({ reads: 12, codes: [0, 0], denied: false });
}, 45_000);
it("refuses indirect detached env-cleared tool children before CLI/TUI I/O, including refresh", async () => {
  const f = fixture();
  const gate = new ApprovalGate({ level: 5, emit: () => { throw new Error("usage must not ask for consent"); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "os.shell.run", workdir: f.root,
    stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  // Windows exercises the orphaned child in its Job. POSIX keeps the
  // ancestor alive: reparented setsid escape is outside macOS/fallback
  // guarantees documented by #351, not a guarantee this test invents.
  const indirect = `const c=require('node:child_process').spawn(${JSON.stringify(process.execPath)},${JSON.stringify(f.args)},{env:{},detached:true,stdio:'inherit',windowsHide:true});${process.platform === "win32" ? "c.unref()" : "c.on('exit',code=>{process.exitCode=code??1})"}`;
  const result = await collect(runInToolExecution(context, () => spawnAttestedCommand(process.execPath, ["-e", indirect],
    { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } })));
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout.trim())).toEqual({ reads: 0, codes: [1, 1], denied: true });
}, 45_000);
it("a real one-shot consent never promotes the tool child to a global usage operator", async () => {
  const f = fixture(true); let prompts = 0;
  const gate = new ApprovalGate({ level: 5, emit: request => { prompts++; gate.resolve({ approvalId: request.approvalId, approved: true }); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "verify.run", workdir: f.root,
    stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const result = await collect(runInToolExecution(context, () => spawnAttestedCommand(process.execPath, f.args,
    { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } })));
  expect(result.code, result.stderr).toBe(0); expect(prompts).toBe(1);
  expect(JSON.parse(result.stdout.trim())).toEqual({ reads: 0, codes: [1, 1], denied: true });
}, 45_000);

it("a later indeterminate OS probe refuses both real-process helpers before global reads", async () => {
  const f = fixture(false, true);
  const result = await collect(spawn(process.execPath, f.args, { cwd: f.root, env: {}, windowsHide: true }));
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout.trim())).toEqual({ reads: 0, codes: [1, 1], denied: true });
}, 45_000);

it("refuses a real registered tool child when discovery enumeration fails with EACCES", async () => {
  const f = fixture(false, false, "admission");
  const result = await collect(spawnToolRunner(process.execPath, f.args,
    { cwd: f.root, env: {}, stateDir: f.root, discoveryDir: f.discoveryDir }));
  expect(result.code, result.stderr).toBe(0);
  const actual = JSON.parse(result.stdout.trim());
  expect(actual.verifiedContainment).toBe(true);
  expect(actual.markerPresent).toBe(false);
  expect(actual.discoveryFailures).toBeGreaterThan(0);
  expect(actual).toMatchObject({ reads: 0, codes: [1, 1], denied: true, verifiedContainment: true, markerPresent: false });
}, 45_000);

it("refuses an admitted real operator on every refresh after discovery becomes unreadable", async () => {
  const f = fixture(false, false, "refresh");
  const result = await collect(spawn(process.execPath, f.args, { cwd: f.root, env: {}, windowsHide: true }));
  expect(result.code, result.stderr).toBe(0);
  const actual = JSON.parse(result.stdout.trim());
  expect(actual.initiallyAdmitted, result.stdout).toBe(true);
  expect(actual.discoveryFailures, result.stdout).toBeGreaterThanOrEqual(4);
  expect(actual).toMatchObject({ reads: 0, codes: [1, 1], denied: true });
}, 45_000);

it("refuses a real registered child when record I/O is unavailable before metadata returns", async () => {
  const f = fixture(false, false, undefined, "admission");
  const result = await collect(spawnToolRunner(process.execPath, f.args,
    { cwd: f.root, env: {}, stateDir: f.root, discoveryDir: f.discoveryDir }));
  expect(result.code, result.stderr).toBe(0);
  const actual = JSON.parse(result.stdout.trim());
  expect(actual.verifiedContainment).toBe(true); expect(actual.markerPresent).toBe(false);
  expect(actual.recordFailures).toBeGreaterThan(0);
  expect(actual).toMatchObject({ reads: 0, codes: [1, 1], denied: true });
}, 45_000);

it("refuses record I/O failure on later opens after admitting a real operator", async () => {
  const result = await unrelatedOperator(operatorFixture("refresh"));
  expect(result.code, "operator-fixture-process-error").toBe(0);
  const actual = JSON.parse(result.stdout.trim());
  expect(actual.initiallyAdmitted, actual.diagnostics.join(", ")).toBe(true);
  expect(actual.recordFailures).toBeGreaterThanOrEqual(4);
  expect(actual).toMatchObject({ reads: 0, codes: [1, 1], denied: true });
}, 45_000);

it("admits a real operator with a verified stale record identity", async () => {
  const f = operatorFixture();
  writeToolRunnerRecord(f.discoveryDir, { version: 1, pid: process.pid, startTime: "expired-identity", executionId: "a".repeat(32), stateDir: f.root, endpoint: "fixture" });
  const result = await collect(spawn(process.execPath, f.args, { cwd: f.root, env: {}, windowsHide: true }));
  expect(result.code, "operator-fixture-process-error").toBe(0);
  const { diagnostics, ...payload } = JSON.parse(result.stdout.trim());
  expect(payload, diagnostics.join(", ")).toEqual({ reads: 12, codes: [0, 0], denied: false });
}, 45_000);

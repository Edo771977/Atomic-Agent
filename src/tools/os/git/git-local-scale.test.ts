import { runCommand } from "../../../sandbox/command-runner.js";
import * as localReadScope from "../../read-scope/git-local-read-scope.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { performance } from "node:perf_hooks";
import { checkLocalGitSource } from "../../read-scope/git-local-read-scope.js";
import { confineReads } from "../../read-scope/index.js";
import { getStateSecretDirectories } from "../../../config/config-file.js";
import * as scratch from "../../read-scope/scratch-paths.js";
import * as secretChecks from "../../read-scope/state-secrets.js";
import { ToolRegistry } from "../../tool-registry.js";
import { buildOsGitFetchTool } from "./git-fetch.js";
import { makeApprovingGate, makeCtx, makeGitRepo, runGitRaw } from "./test-helpers.js";
const roots:string[]=[];
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});},120000);
async function fixture(){
 const work=await makeGitRepo();roots.push(work);writeFileSync(join(work,"a"),"seed");await runGitRaw(work,["add","a"]);await runGitRaw(work,["commit","-qm","seed"]);
 const source=join(work,"source.git");await runGitRaw(work,["clone","--bare","-q",".",source]);
 await runGitRaw(work,["remote","add","origin",source]);
 for(const cwd of [work,source]){await runGitRaw(cwd,["config","gc.auto","0"]);await runGitRaw(cwd,["config","maintenance.auto","false"]);}
 return {work,source};
}
function objects(source:string,count:number){
 const dirs=new Set<string>();
 for(let i=0;i<count;i++){const content=Buffer.from(`inert blob ${i}\n`),data=Buffer.concat([Buffer.from(`blob ${content.length}\0`),content]),sha=createHash("sha1").update(data).digest("hex"),dir=join(source,"objects",sha.slice(0,2));
 if(!dirs.has(dir)){mkdirSync(dir,{recursive:true});dirs.add(dir);}writeFileSync(join(dir,sha.slice(2)),deflateSync(data));}
}
function registry(scope:"working-dir"|"unrestricted",stateSecrets?:secretChecks.StateSecrets){
 vi.spyOn(scratch,"scratchDirs").mockReturnValue([]);const gate=makeApprovingGate(),requests=vi.spyOn(gate,"request"),registry=new ToolRegistry();
 registry.register(buildOsGitFetchTool({approvals:gate,approvalRequired:true,isRemoteSyncEnabled:()=>true,env:{},urlDataGuard:"off"}));
 confineReads(registry,{grantedDirs:()=>[],readScope:()=>scope,stateSecrets,approvals:{approvals:gate,approvalRequired:true}});return {registry,requests};
}
describe("round 5.2: large local repositories",()=>{
 it("fixture repositories use canonical paths even through a temporary-directory alias",async()=>{
  const root=mkdtempSync(join(tmpdir(),"git-fixture-alias-"));roots.push(root);
  const physical=join(root,"physical"),alias=join(root,"alias");mkdirSync(physical);
  symlinkSync(physical,alias,process.platform==="win32"?"junction":"dir");
  for(const name of ["TMPDIR","TEMP","TMP"])vi.stubEnv(name,alias);
  const repo=await makeGitRepo("canonical-fixture-");
  expect(repo).toBe(realpathSync.native(repo));
 },30000);
 it("checks regular-file secrets without canonicalizing every loose object",async()=>{
  const f=await fixture();objects(f.source,5000);
  const checks=vi.spyOn(secretChecks,"findStateSecretReads"),{registry:tools}=registry("working-dir",{stateDir:f.work,files:[join(f.work,"private-key")]});
  expect((await tools.invoke("os.git.fetch",{},makeCtx(f.work))).status).toBe("ok");
  expect(checks.mock.calls.length).toBeLessThan(1500);
 },120000);
 it("checks a sign-in folder through a Git objects directory alias before reading children", async () => {
  const f = await fixture();
  const stateDir = mkdtempSync(join(tmpdir(), "git-state-inventory-"));
  roots.push(stateDir);
  const credentials = join(stateDir, "mcp-oauth", "nested");
  mkdirSync(credentials, { recursive: true });
  writeFileSync(join(credentials, "inert-entry.json"), "{}");
  symlinkSync(credentials, join(f.source, "objects", "80"), process.platform === "win32" ? "junction" : "dir");
  const secretDirectories = getStateSecretDirectories(stateDir);
  const { registry: tools, requests } = registry("unrestricted", { stateDir, files: secretDirectories, secretDirectories });
  expect((await tools.invoke("os.git.fetch", {}, makeCtx(f.work))).status).toBe("ok");
  expect(requests.mock.calls.some(([request]) => request.category === "state_secret")).toBe(true);
 }, 30000);
 it("retains a secret-file check through a protected directory alias in unrestricted scope",async()=>{
  const f=await fixture(),outside=await makeGitRepo();roots.push(outside);
  const leaf=join(f.source,"objects/80");mkdirSync(leaf,{recursive:true});writeFileSync(join(leaf,"secret-key"),"inert");
  const alias=join(outside,"alias");symlinkSync(leaf,alias,process.platform==="win32"?"junction":"dir");
  const {registry:tools,requests}=registry("unrestricted",{stateDir:outside,files:[join(alias,"secret-key")]});
  expect((await tools.invoke("os.git.fetch",{},makeCtx(f.work))).status).toBe("ok");
  expect(requests.mock.calls.some(([request])=>request.category==="state_secret")).toBe(true);
 },30000);
 it.each([{kind:"objects",count:5000,scope:"working-dir"},{kind:"objects",count:50000,scope:"working-dir"},{kind:"refs",count:5000,scope:"working-dir"},{kind:"objects",count:5000,scope:"unrestricted"}] as const)("$count $kind in $scope need no outside-read request",async({kind,count,scope})=>{
  const f=await fixture();if(kind==="objects")objects(f.source,count);else{const sha=(await runGitRaw(f.work,["rev-parse","HEAD"])).stdout;mkdirSync(join(f.source,"refs/heads"),{recursive:true});for(let i=0;i<count;i++)writeFileSync(join(f.source,"refs/heads",`inert-${i}`),sha);}
  const baselineArgs=["fetch","--quiet","--no-recurse-submodules","--upload-pack=git-upload-pack","origin"];
  // Prime ref creation separately: 5000 loose ref writes can exceed the small generic fixture timeout on Windows.
  const prime=await runCommand("git",baselineArgs,{cwd:f.work,env:{...process.env,GIT_TERMINAL_PROMPT:"0"},timeoutMs:120000});expect(prime.exitCode).toBe(0);
  let start=performance.now();const raw=await runCommand("git",baselineArgs,{cwd:f.work,env:{...process.env,GIT_TERMINAL_PROMPT:"0"},timeoutMs:120000});expect(raw.exitCode).toBe(0);const baseline=performance.now()-start;
  const {registry:tools,requests}=registry(scope);start=performance.now();const result=await tools.invoke("os.git.fetch",{},makeCtx(f.work));const elapsed=performance.now()-start;
  console.info("local Git scale",{kind,count,scope,baselineMs:Math.round(baseline),operationMs:Math.round(elapsed)});
  expect(result.status).toBe("ok");expect(requests.mock.calls.filter(([request])=>request.category==="fs_read_outside")).toHaveLength(0);
  expect(elapsed).toBeLessThan(baseline*8+(process.platform==="win32"?15000:5000));
 },120000);
 it("still finds an outside link inside a large object tree",async()=>{
  const f=await fixture();objects(f.source,5000);const outside=await makeGitRepo();roots.push(outside);
  const nested=join(f.source,"objects/80/nested");mkdirSync(nested,{recursive:true});symlinkSync(process.platform==="win32"?outside:relative(nested,outside),join(nested,"outside"),process.platform==="win32"?"junction":"dir");
  await expect(checkLocalGitSource(f.source,f.work,async path=>{if(relative(f.work,path).startsWith(".."))throw new Error("outside link");})).rejects.toThrow("outside link");
 },120000);
 it("reuses an inspection but invalidates it when objects/info changes",async()=>{
  const f=await fixture();objects(f.source,1000);const check=vi.fn(async(path:string)=>{if(relative(f.work,path).startsWith(".."))throw new Error("outside link");});
  const cache=new Map(),inspect=checkLocalGitSource;
  await inspect(f.source,f.work,check,{cache});const first=check.mock.calls.length;
  await inspect(f.source,f.work,check,{cache});await inspect(f.source,f.work,check,{cache});
  expect(check.mock.calls.length-first).toBeLessThan(32);
  const outside=await makeGitRepo();roots.push(outside);writeFileSync(join(f.source,"objects/info/alternates"),join(outside,".git/objects")+"\n");
  await expect(inspect(f.source,f.work,check,{cache})).rejects.toThrow("outside link");
 },120000);
});

it.each(["working-dir","unrestricted"] as const)("incomplete inspection asks once per operation only in %s",async scope=>{
 const f=await fixture();objects(f.source,30);
 const original=localReadScope.checkLocalGitSource;
 vi.spyOn(localReadScope,"checkLocalGitSource").mockImplementation((url,root,check,options)=>original(url,root,check,{...options,entryLimit:8}));
 const {registry:tools,requests}=registry(scope);
 for(let i=1;i<=2;i++){
  expect((await tools.invoke("os.git.fetch",{},makeCtx(f.work))).status).toBe("ok");
  expect(requests.mock.calls.filter(([request])=>request.category==="fs_read_outside")).toHaveLength(scope==="working-dir"?i:0);
 }
},30000);
it.each([false, true])("rechecks an initially unresolved objects directory with fallback selector %s", async (hasFallback) => {
 const root = mkdtempSync(join(tmpdir(), "git-pending-metadata-"));
 roots.push(root);
 const source = join(root, "source.git");
 const pending = join(root, "pending");
 mkdirSync(join(source, "refs"), { recursive: true });
 writeFileSync(join(source, "HEAD"), "ref: refs/heads/main\n");
 symlinkSync(pending, join(source, "objects"), process.platform === "win32" ? "junction" : "dir");
 if (hasFallback) {
  const fallback = source + ".git";
  mkdirSync(join(fallback, "refs"), { recursive: true });
  mkdirSync(join(fallback, "objects"));
  writeFileSync(join(fallback, "HEAD"), "ref: refs/heads/main\n");
 }
 const observed: string[] = [];
 const check = async (path: string) => { observed.push(path); };
 const cache = new Map<string, { unchanged: () => Promise<boolean> }>();
 await checkLocalGitSource(source, root, check, { cache });
 mkdirSync(pending);
 observed.length = 0;
 await checkLocalGitSource(source, root, check, { cache });
 expect(observed).toContain(realpathSync.native(pending));
});
it("invalidates the operation cache when packed-refs changes",async()=>{
 const f=await fixture();objects(f.source,1000);const check=vi.fn(async()=>undefined),cache=new Map();
 await checkLocalGitSource(f.source,f.work,check,{cache});const first=check.mock.calls.length;
 writeFileSync(join(f.source,"packed-refs"),`# pack-refs with: peeled fully-peeled sorted\n${(await runGitRaw(f.work,["rev-parse","HEAD"])).stdout.trim()} refs/heads/main\n`);
 await checkLocalGitSource(f.source,f.work,check,{cache});expect(check.mock.calls.length-first).toBeGreaterThan(1000);
});

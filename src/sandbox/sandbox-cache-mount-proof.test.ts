import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterAll, expect, it } from "vitest";
import { buildCommandEnv } from "./command-env.js";
import { runCommand } from "./command-runner.js";
import { buildOsSandboxPolicy, buildSeatbeltProfile, findBwrap, SANDBOX_EXEC, wrapWithOsSandbox } from "./os-sandbox.js";
import { withSandboxCacheEnv } from "./sandbox-cache-env.js";

const checkout = realpathSync.native(process.cwd());
const base = realpathSync.native(mkdtempSync(join(checkout, ".cache mount proof ")));
const home = join(base,"fixture home"), work = join(home,"nested project"), scratch = join(base,"private temp");
mkdirSync(work,{recursive:true});mkdirSync(scratch);
const caches=[".npm/_cacache",".npm/_npx",".cache/pip",".cache/yarn",".cache/go-build",".cache/node-gyp",".yarn/berry/cache",".pnpm-store",".bun/install/cache",".cargo/registry",".cargo/git",".rustup/tmp","go/pkg/mod",".gradle/caches",".m2/repository","Library/Caches/pip","Library/Caches/Yarn","Library/Caches/pnpm","Library/Caches/go-build","Library/Caches/node-gyp","Library/Developer/Xcode/DerivedData"];
for(const name of caches){mkdirSync(join(home,name),{recursive:true});writeFileSync(join(home,name,"seed.txt"),"original shared bytes");}
const policy=()=>buildOsSandboxPolicy({workspaceRoots:[work],home,tmp:scratch,stateDir:join(base,"state"),network:false});
afterAll(()=>{if(dirname(base)!==checkout||!relative(checkout,base).startsWith(".cache mount proof "))throw Error("Unsafe fixture cleanup");rmSync(base,{recursive:true,force:true});});
it("keeps shared home caches out of explicit writable roots while accepting the normal nested project and private temp",()=>{
  const p=policy();expect(p.workspaceRoots).toEqual([work]);expect(p.writableRoots).toContain(work);expect(p.writableRoots).toContain(scratch);
  for(const name of caches)expect(p.writableRoots).not.toContain(join(home,name));
  expect(p.writableRoots).not.toContain(home);expect(p.writableRoots).not.toContain(dirname(home));
});
it("Seatbelt write policy is a deny plus parameterized workspace/temp grants, without a home/cache write grant",()=>{
  const p=policy(),profile=buildSeatbeltProfile(p);
  expect(profile).toContain("(deny file-write*)");
  expect(profile).toContain('(allow file-write* (subpath (param "W0"))');
  expect(profile).not.toContain('(allow file-write* (subpath (param "HOME_ROOT"))');
  for(const name of caches)expect(profile).not.toContain(join(home,name));
});
it.runIf(process.platform==="win32")("Windows policy accepts a normal linked project through native 8.3 spellings [requires Windows host]",()=>{
  const alias=join(base,"project alias");symlinkSync(work,alias,"junction");
  const short=execFileSync("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",["-NoProfile","-NonInteractive","-Command",`$f=New-Object -ComObject Scripting.FileSystemObject; $f.GetFolder('${alias.replaceAll("'","''")}').ShortPath`],{encoding:"utf8"}).trim();
  expect(short).toMatch(/~/);expect(buildOsSandboxPolicy({workspaceRoots:[short],home,tmp:scratch,network:false}).workspaceRoots).toEqual([work]);
});
const linux = process.platform === "linux" && findBwrap() !== null;
const mac = process.platform === "darwin" && existsSync(SANDBOX_EXEC);
async function nativeProof():Promise<void>{
  const shared=join(home,".npm","_cacache","seed.txt"),ordinary=join(work,"ordinary file.txt"),privateRoot=join(scratch,"tool cache");
  const program=`const fs=require('node:fs'),path=require('node:path');const [shared,ordinary]=process.argv.slice(1);try{fs.writeFileSync(shared,'poisoned shared bytes')}catch{};fs.writeFileSync(ordinary,'normal project accepted');fs.mkdirSync(process.env.npm_config_cache,{recursive:true});fs.writeFileSync(path.join(process.env.npm_config_cache,'private.txt'),'private cache accepted');`;
  const p=policy(),wrapped=wrapWithOsSandbox(process.execPath,["-e",program,shared,ordinary],p,{cwd:work});
  expect(wrapped.ok).toBe(true);if(!wrapped.ok)throw Error(wrapped.reason);
  const env=withSandboxCacheEnv(buildCommandEnv(process.env),privateRoot);
  const result=await runCommand(wrapped.command,[...wrapped.args],{cwd:work,env,fd3Input:wrapped.fd3Input,timeoutMs:60_000});
  expect({exit:result.exitCode,stderr:result.stderr}).toEqual({exit:0,stderr:""});
  expect(readFileSync(shared,"utf8")).toBe("original shared bytes");expect(readFileSync(ordinary,"utf8")).toBe("normal project accepted");
  // A backend may keep /tmp private; the child success above is the cache receipt.
}
it.runIf(linux)(`Linux native cache mount isolation${linux?"":" [skipped: missing Linux host or trusted Bubblewrap]"}`,nativeProof,60_000);
it.runIf(mac)(`macOS native cache mount isolation${mac?"":" [skipped: missing macOS host or sandbox-exec]"}`,nativeProof,60_000);

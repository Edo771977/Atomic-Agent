import { buildOsGitCloneTool } from "./git-clone.js";
import * as localReadScope from "../../read-scope/git-local-read-scope.js";
import { buildOsGitPullTool } from "./git-pull.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { checkLocalGitSource } from "../../read-scope/git-local-read-scope.js";
import { ToolRegistry } from "../../tool-registry.js";
import { confineReads } from "../../read-scope/index.js";
import * as scratch from "../../read-scope/scratch-paths.js";
import { buildOsGitFetchTool } from "./git-fetch.js";
import { makeApprovingGate, makeDenyingGate, makeCtx, makeGitRepo, runGitRaw } from "./test-helpers.js";
const roots: string[]=[];
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs(); for(const root of roots.splice(0)) rmSync(root,{recursive:true,force:true});});
async function fixture() {
  const root=mkdtempSync(join(tmpdir(),"git-file-scope-")); roots.push(root);
  const work=await makeGitRepo(); roots.push(work);
  const source=join(work,"source.git");
  writeFileSync(join(work,"a"),"seed");await runGitRaw(work,["add","a"]);await runGitRaw(work,["commit","-qm","seed"]);
  await runGitRaw(work,["clone","--bare","-q",".",source]);
  return {root,work,source};
}
// File symlinks require a Windows privilege; these fixtures run with real Linux links.
describe.skipIf(process.platform === "win32")("round 4.3: individual Git metadata links",()=>{
  it.each(["loose object","pack","packed-refs","ref","HEAD","alternates","http-alternates"])("refuses an outside %s link before Git transfer",async kind=>{
    const f=await fixture(); let path:string;
    if(kind==="pack") { await runGitRaw(f.source,["repack","-ad"]);path=join(f.source,"objects/pack",readdirSync(join(f.source,"objects/pack")).find(name=>name.endsWith(".pack"))!); }
    else if(kind==="loose object") {const fan=readdirSync(join(f.source,"objects")).find(name=>/^[a-f0-9]{2}$/.test(name))!;path=join(f.source,"objects",fan,readdirSync(join(f.source,"objects",fan))[0]!);}
    else if(kind==="packed-refs"){await runGitRaw(f.source,["pack-refs","--all"]);path=join(f.source,"packed-refs");}
    else if(kind==="ref"){path=join(f.source,"refs/heads/main");mkdirSync(join(f.source,"refs/heads"),{recursive:true});writeFileSync(path,(await runGitRaw(f.work,["rev-parse","HEAD"])).stdout);}
    else if(kind==="HEAD")path=join(f.source,"HEAD");
    else {path=join(f.source,"objects/info",kind);mkdirSync(join(f.source,"objects/info"),{recursive:true});writeFileSync(path,"");}
    const outside=join(f.root,"outside");copyFileSync(path,outside);rmSync(path);symlinkSync(relative(join(path,".."),outside),path);
    // Git can still read the source without our scope validator.
    if(kind!=="HEAD")expect((await runGitRaw(f.work,["ls-remote",f.source,"HEAD"])).stdout).toContain("HEAD"); // Git itself refuses some HEAD symlinks; preflight must still stop before transfer.
    vi.spyOn(scratch,"scratchDirs").mockReturnValue([]);
    const options={approvals:makeApprovingGate(),approvalRequired:true,isRemoteSyncEnabled:()=>true,env:{},urlDataGuard:"off" as const};
    const registry=new ToolRegistry();registry.register(buildOsGitFetchTool(options));
    confineReads(registry,{grantedDirs:()=>[],readScope:()=>"working-dir",approvals:{approvals:makeDenyingGate(),approvalRequired:true}});
    const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
    const refused=await registry.invoke("os.git.fetch",{remote:f.source},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
    expect(refused).toBe(true);
    expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git fetch /);
  });
});
describe("round 4.3: bounded inspection approval",()=>{
  it.each([false,true])("requires an explicit read-scope decision for an incomplete scan, approved=%s",async approved=>{
    const f=await fixture();mkdirSync(join(f.source,"objects/aa"),{recursive:true});for(let i=0;i<5;i++)writeFileSync(join(f.source,"objects/aa",`inert-${i}`),"");
    const approveIncomplete=vi.fn(async()=>{if(!approved)throw new Error("inspection declined");});
    const check=checkLocalGitSource;
    const result=check(f.source,f.work,async()=>undefined,{entryLimit:8,approveIncomplete});
    if(approved)await result;else await expect(result).rejects.toThrow("inspection declined");
    expect(approveIncomplete).toHaveBeenCalledOnce();
  });
  it("accepts an incomplete scan after one explicit decision",async()=>{
    const f=await fixture();mkdirSync(join(f.source,"objects/aa"),{recursive:true});for(let i=0;i<80;i++)writeFileSync(join(f.source,"objects/aa",`inert-${i}`),"");
    const approveIncomplete=vi.fn(async()=>undefined),check=checkLocalGitSource;
    await expect(check(f.source,f.work,async()=>undefined,{entryLimit:8,approveIncomplete})).resolves.toBeUndefined();
    expect(approveIncomplete).toHaveBeenCalledOnce();
  });
});

it("follows nested local alternates without granting their outside target",async()=>{
  const f=await fixture(),inside=join(f.work,"alternate-objects"),outside=join(f.root,"objects");
  mkdirSync(join(inside,"info"),{recursive:true});mkdirSync(outside);
  writeFileSync(join(f.source,"objects/info/alternates"),"../../alternate-objects\n");
  writeFileSync(join(inside,"info/alternates"),outside+"\n");
  await expect(checkLocalGitSource(f.source,f.work,async path=>{if(relative(f.work,path).startsWith(".."))throw new Error("outside target");})).rejects.toThrow("outside target");
});
it("asks the dispatch approval gate before extending inspection and transfers nothing if declined",async()=>{
  const f=await fixture();mkdirSync(join(f.source,"objects/aa"),{recursive:true});
  for(let i=0;i<30;i++)writeFileSync(join(f.source,"objects/aa",`inert-${i}`),"");
  vi.spyOn(scratch,"scratchDirs").mockReturnValue([]);
  const actualInspector=localReadScope.checkLocalGitSource;
  vi.spyOn(localReadScope,"checkLocalGitSource").mockImplementation((url,root,check,options)=>actualInspector(url,root,check,{...options,entryLimit:8}));
  const gate=makeDenyingGate(),request=vi.spyOn(gate,"request"),registry=new ToolRegistry();
  registry.register(buildOsGitFetchTool({approvals:makeApprovingGate(),approvalRequired:true,isRemoteSyncEnabled:()=>true,env:{},urlDataGuard:"off"}));
  confineReads(registry,{grantedDirs:()=>[],readScope:()=>"working-dir",approvals:{approvals:gate,approvalRequired:true}});
  const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
  const refused=await registry.invoke("os.git.fetch",{remote:f.source},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
  expect(refused).toBe(true);expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0]).toMatchObject({category:"fs_read_outside",reason:expect.stringContaining("200000")});
  expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git fetch /);
},60000);

it("refuses absent alternate targets even with an incomplete-scan decision",async()=>{
  const f=await fixture();
  writeFileSync(join(f.source,"objects/info/alternates"),Array.from({length:80},(_,i)=>`missing-${i}`).join("\n"));
  const approveIncomplete=vi.fn(async()=>undefined);
  await expect(checkLocalGitSource(f.source,f.work,async()=>undefined,{entryLimit:8,approveIncomplete})).rejects.toThrow(/physical local Git source/);
  expect(approveIncomplete).not.toHaveBeenCalled();
});

it("checks the exact configured local path bytes, including a leading space",async()=>{
  const f=await fixture(),outside=join(f.root,"private.git"),alias=join(f.work," spaced.git");
  await runGitRaw(f.root,["clone","--bare","-q",f.source,outside]);
  symlinkSync(process.platform==="win32"?outside:relative(f.work,outside),alias,process.platform==="win32"?"junction":"dir");
  await runGitRaw(f.work,["remote","add","spaced"," spaced.git"]);
  expect((await runGitRaw(f.work,["ls-remote","spaced","HEAD"])).stdout).toContain("HEAD");
  vi.spyOn(scratch,"scratchDirs").mockReturnValue([]);
  const registry=new ToolRegistry();registry.register(buildOsGitFetchTool({approvals:makeApprovingGate(),approvalRequired:true,isRemoteSyncEnabled:()=>true,env:{},urlDataGuard:"off"}));
  confineReads(registry,{grantedDirs:()=>[],readScope:()=>"working-dir",approvals:{approvals:makeDenyingGate(),approvalRequired:true}});
  const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
  const refused=await registry.invoke("os.git.fetch",{remote:"spaced"},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
  expect(refused).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git fetch /);
});

it("refuses ambiguous gitfile whitespace instead of validating a different target",async()=>{
  const f=await fixture(),outside=join(f.root,"private.git"),wrapper=join(f.work,"wrapper");
  await runGitRaw(f.root,["clone","--bare","-q",f.source,outside]);mkdirSync(wrapper);
  for(const [name,target] of [["target.git",f.source],[" target.git",outside]])symlinkSync(process.platform==="win32"?target!:relative(wrapper,target!),join(wrapper,name!),process.platform==="win32"?"junction":"dir");
  writeFileSync(join(wrapper,".git"),"gitdir:  target.git\n");
  expect((await runGitRaw(f.work,["ls-remote",wrapper,"HEAD"])).stdout).toContain("HEAD");
  const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);vi.spyOn(scratch,"scratchDirs").mockReturnValue([]);
  const registry=new ToolRegistry();registry.register(buildOsGitFetchTool({approvals:makeApprovingGate(),approvalRequired:true,isRemoteSyncEnabled:()=>true,env:{},urlDataGuard:"off"}));
  confineReads(registry,{grantedDirs:()=>[],readScope:()=>"working-dir",approvals:{approvals:makeDenyingGate(),approvalRequired:true}});
  const refused=await registry.invoke("os.git.fetch",{remote:wrapper},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
  expect(refused).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git fetch /);
});

function scopedTransfer(verb: string) {
  vi.spyOn(scratch,"scratchDirs").mockReturnValue([]);
  const registry=new ToolRegistry(),options={approvals:makeApprovingGate(),approvalRequired:true,isRemoteSyncEnabled:()=>true,env:{},urlDataGuard:"off" as const};
  registry.register(verb==="clone"?buildOsGitCloneTool(options):verb==="pull"?buildOsGitPullTool(options):buildOsGitFetchTool(options));
  confineReads(registry,{grantedDirs:()=>[],readScope:()=>"working-dir",approvals:{approvals:makeDenyingGate(),approvalRequired:true}});
  return registry;
}
describe("round 5.1: exact alternate lines and bounded nesting",()=>{
  it.each(["fetch","pull"].flatMap(verb=>["CR","CRLF","tab","control","DEL","nested missing"].map(kind=>({verb,kind}))))("$verb refuses $kind before transfer",async({verb,kind})=>{
    const f=await fixture(),inside=join(f.work,"alternate-objects");mkdirSync(join(inside,"info"),{recursive:true});
    let target=inside;
    if(kind==="CR")target+="\r";
    if(kind==="CRLF")target+="\r\n";
    if(kind==="tab")target+="\t";
    if(kind==="DEL")target+="\u007f";
    if(kind==="control")target+="\u0001";
    if(kind==="nested missing")writeFileSync(join(inside,"info/alternates"),"missing-target\n");
    writeFileSync(join(f.source,"objects/info/alternates"),target+(kind==="CRLF"||kind==="CR"?"":"\n"));
    const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
    const registry=scopedTransfer(verb);
    const refused=await registry.invoke(`os.git.${verb}`,{remote:f.source,branch:"main"},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
    expect(refused).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git (?:fetch|pull) /);
  });
  it.each(["fetch","pull"])("%s accepts five alternate edges with LF",async verb=>{
    const f=await fixture();let previous=join(f.source,"objects");
    for(let i=0;i<5;i++){const next=join(f.work,`valid-${i}`);mkdirSync(join(next,"info"),{recursive:true});writeFileSync(join(previous,"info/alternates"),next+"\n");previous=next;}
    expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:f.source,branch:"main"},makeCtx(f.work))).status).toBe("ok");
  });
});

it.skipIf(process.platform==="win32" || process.getuid?.()===0).each(["fetch","pull"])("round 5.1: %s rejects an unreadable later alternate",async verb=>{
  const f=await fixture(),first=join(f.work,"first-objects"),privateObjects=join(f.work,"unreadable-objects");
  mkdirSync(join(first,"info"),{recursive:true});mkdirSync(privateObjects);
  writeFileSync(join(f.source,"objects/info/alternates"),first+"\n");writeFileSync(join(first,"info/alternates"),privateObjects+"\n");chmodSync(privateObjects,0);
  try{
    const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
    const refused=await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:f.source,branch:"main"},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
    expect(refused).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git (?:fetch|pull) /);
  }finally{chmodSync(privateObjects,0o755);}
});

describe("round 5.4: enter_repo selects the effective local repository",()=>{
 it.each(["fetch","pull","clone"].flatMap(verb=>["absent","ordinary","gitfile","relative remote"].map(kind=>({verb,kind}))))("$verb scopes the selected suffix for $kind",async({verb,kind})=>{
  const f=await fixture(),outside=join(f.root,"private.git"),base=join(f.work,"alias");await runGitRaw(f.root,["clone","--bare","-q",f.source,outside]);
  if(kind==="ordinary")mkdirSync(base);
  if(kind==="gitfile"){mkdirSync(base+".git");writeFileSync(join(base+".git",".git"),`gitdir: ${relative(base+".git",outside)}\n`);}
  else symlinkSync(process.platform==="win32"?outside:relative(f.work,outside),base+".git",process.platform==="win32"?"junction":"dir");
  let operand=base;
  if(kind==="relative remote"){
   if(verb==="clone"){const global=join(f.root,"global");writeFileSync(global,"");vi.stubEnv("GIT_CONFIG_GLOBAL",global);vi.stubEnv("GIT_CONFIG_NOSYSTEM","1");await runGitRaw(f.work,["config","--file",global,"url.alias.insteadOf","selected-source:"]);operand="selected-source:";}
   else {await runGitRaw(f.work,["remote","add","selected","alias"]);operand="selected";}
  }
  if(verb==="clone")await runGitRaw(f.work,["clone","-q",operand,join(f.root,"control-clone")]);
  else expect((await runGitRaw(f.work,["ls-remote",operand,"HEAD"])).stdout).toContain("HEAD");
  const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
  const result=await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:operand,url:operand,branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work)).then(value=>value.status==="error",()=>true);
  expect(result).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git (?:fetch|pull|clone) /);
 });
 it.each(["fetch","pull","clone"])("%s keeps a legitimate suffixed repository usable",async verb=>{
  const f=await fixture(),base=join(f.work,"allowed");await runGitRaw(f.work,["clone","--bare","-q",f.source,base+".git"]);
  const check=vi.fn(async(_path:string)=>undefined);await checkLocalGitSource(base,f.work,check);
  expect(check.mock.calls.some(([path])=>path.includes("allowed.git"))).toBe(true);
  expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:base,url:base,branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work))).status).toBe("ok");
 });
});

it.each(["fetch","pull","clone"])("round 5.4: %s accepts a direct gitfile operand",async verb=>{
 const f=await fixture(),pointer=join(f.work,"pointer");writeFileSync(pointer,`gitdir: ${relative(f.work,f.source)}\n`);
 expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:pointer,url:pointer,branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work))).status).toBe("ok");
});
it("round 5.4: chooses the first valid candidate without inspecting later outside repositories",async()=>{
 const f=await fixture(),base=join(f.work,"first"),outside=join(f.root,"private.git");mkdirSync(base);
 await runGitRaw(f.work,["clone","--bare","-q",f.source,join(base,".git")]);await runGitRaw(f.root,["clone","--bare","-q",f.source,outside]);
 symlinkSync(process.platform==="win32"?outside:relative(f.work,outside),base+".git",process.platform==="win32"?"junction":"dir");
 await checkLocalGitSource(base,f.work,async path=>{if(relative(f.work,path).startsWith(".."))throw new Error("later candidate was inspected");});
 expect((await scopedTransfer("fetch").invoke("os.git.fetch",{remote:base},makeCtx(f.work))).status).toBe("ok");
});
it("round 5.4: invalidates cached selection when a higher-priority candidate appears",async()=>{
 const f=await fixture(),base=join(f.work,"changing"),outside=join(f.root,"private.git"),cache=new Map();await runGitRaw(f.work,["clone","--bare","-q",f.source,base+".git"]);
 const check=async(path:string)=>{if(relative(f.work,path).startsWith(".."))throw new Error("new outside candidate");};await checkLocalGitSource(base,f.work,check,{cache});
 await runGitRaw(f.root,["clone","--bare","-q",f.source,outside]);mkdirSync(base);symlinkSync(process.platform==="win32"?outside:relative(base,outside),join(base,".git"),process.platform==="win32"?"junction":"dir");
 await expect(checkLocalGitSource(base,f.work,check,{cache})).rejects.toThrow("new outside candidate");
});
it("round 5.4: clone keeps its legitimate bundle suffix fallback",async()=>{
 const f=await fixture(),base=join(f.work,"export");await runGitRaw(f.work,["bundle","create",base+".bundle","--all"]);
 expect((await scopedTransfer("clone").invoke("os.git.clone",{url:base,dest:join(f.work,"cloned")},makeCtx(f.work))).status).toBe("ok");
});

it("round 5.6: source include.path is a documented uninspected read",async()=>{
 const f=await fixture(),outside=join(f.root,"inert-source-include");writeFileSync(outside,"INVALID INERT CONFIG\n");
 await runGitRaw(f.work,["config","--file",join(f.source,"config"),"include.path",outside]);
 await checkLocalGitSource(f.source,f.work,async path=>{if(relative(f.work,path).startsWith(".."))throw new Error("inspected outside target");});
 await expect(runGitRaw(f.work,["ls-remote",f.source,"HEAD"])).rejects.toThrow("inert-source-include");
});
it.skipIf(process.platform==="win32")("round 5.6: source shallow links remain outside the inspected selectors",async()=>{
 const f=await fixture(),outside=join(f.root,"shallow-target");writeFileSync(outside,"INERT-SHALLOW-LINE\n");symlinkSync(relative(f.source,outside),join(f.source,"shallow"));
 await checkLocalGitSource(f.source,f.work,async path=>{if(relative(f.work,path).startsWith(".."))throw new Error("inspected outside shallow");});
 const client=join(f.root,"empty-client");mkdirSync(client);await runGitRaw(client,["init","-q"]);
 await expect(runGitRaw(client,["fetch",f.source,"HEAD"])).rejects.toThrow(/shallow/i);
});

it.each(["fetch","pull","clone"])("round 5.4: %s preserves link/.. after home expansion",async verb=>{
 const f=await fixture(),outside=join(f.root,"source"),inside=join(f.work,"source"),deep=join(f.root,"deep");
 await runGitRaw(f.root,["clone","--bare","-q",f.source,outside]);await runGitRaw(f.work,["clone","--bare","-q",f.source,inside]);mkdirSync(deep);
 symlinkSync(process.platform==="win32"?deep:relative(f.work,deep),join(f.work,"link"),process.platform==="win32"?"junction":"dir");
 vi.stubEnv("HOME",f.work);vi.stubEnv("USERPROFILE",f.work);
 const operand="~/link/../source";expect((await runGitRaw(f.work,["ls-remote",operand,"HEAD"])).stdout).toContain("HEAD");
 const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
 const refused=await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:operand,url:operand,branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
 expect(refused).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git (?:fetch|pull|clone) /);
});

it.each(["fetch","pull"])("round 5.4: %s keeps a legitimate home-relative suffixed source",async verb=>{
 const f=await fixture();await runGitRaw(f.work,["clone","--bare","-q",f.source,join(f.work,"home-allowed.git")]);
 vi.stubEnv("HOME",f.work);vi.stubEnv("USERPROFILE",f.work);
 expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:"~/home-allowed",url:"~/home-allowed",branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work))).status).toBe("ok");
});

it("round 5.4: clone requires an absolute home source and keeps that form usable",async()=>{
 const f=await fixture(),source=join(f.work,"home-allowed.git");await runGitRaw(f.work,["clone","--bare","-q",f.source,source]);
 vi.stubEnv("HOME",f.work);vi.stubEnv("USERPROFILE",f.work);const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
 const refused=await scopedTransfer("clone").invoke("os.git.clone",{url:"~/home-allowed",dest:join(f.work,"cloned")},makeCtx(f.work)).then(result=>result.summary,(error:Error)=>error.message);
 expect(refused).toMatch(/clone.*home.*absolute/);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git clone /);
 expect((await scopedTransfer("clone").invoke("os.git.clone",{url:source,dest:join(f.work,"cloned")},makeCtx(f.work))).status).toBe("ok");
});

describe.skipIf(process.platform === "win32")("round 6.1: dangling symbolic HEAD does not hide a repository",()=>{
 it.each(["fetch","pull","clone"].flatMap(verb=>["plain","control"].map(head=>({verb,head}))))("$verb inspects alternates with a $head unborn HEAD",async({verb,head})=>{
  const f=await fixture(),outside=join(f.root,"outside-objects");mkdirSync(outside);
  await runGitRaw(f.work,["remote","add","origin",f.source]);
  rmSync(join(f.source,"HEAD"));symlinkSync("refs/heads/unborn"+(head==="control"?"\n":""),join(f.source,"HEAD"));
  writeFileSync(join(f.source,"objects/info/alternates"),outside+"\n");
  expect((await runGitRaw(f.work,["ls-remote",f.source,"refs/heads/main"])).stdout).toContain("refs/heads/main");
  const trace=join(f.root,"trace");vi.stubEnv("GIT_TRACE",trace);
  const refused=await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:"origin",url:f.source,branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work)).then(result=>result.status==="error",()=>true);
  expect(refused).toBe(true);expect(existsSync(trace)?readFileSync(trace,"utf8"):"").not.toMatch(/built-in: git (?:fetch|pull|clone) /);
 });
 it.each(["fetch","pull","clone"])("%s keeps an in-scope repository with an unborn symbolic HEAD usable",async verb=>{
  const f=await fixture();rmSync(join(f.source,"HEAD"));symlinkSync("refs/heads/unborn",join(f.source,"HEAD"));
  await runGitRaw(f.work,["remote","add","origin",f.source]);
  expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:"origin",url:f.source,branch:"main",dest:join(f.work,"cloned")},makeCtx(f.work))).status).toBe("ok");
 });
});

describe("round 6.2: Git alternate comments and six-edge reachability",()=>{
 it.each(["fetch","pull"])("%s ignores column-zero comments without resolving their text",async verb=>{
  const f=await fixture();writeFileSync(join(f.source,"objects/info/alternates"),"# inert missing path\n# inert CRLF comment\r\n\n");
  expect((await runGitRaw(f.source,["cat-file","-p","HEAD"])).stdout).toContain("seed");
  expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:f.source,branch:"main"},makeCtx(f.work))).status).toBe("ok");
 });
 it.each(["fetch","pull"].flatMap(verb=>[false,true].map(ignoredSeventh=>({verb,ignoredSeventh}))))("$verb reads six edges and matches Git's ignored seventh=$ignoredSeventh",async({verb,ignoredSeventh})=>{
  const f=await fixture(),original=join(f.source,"objects");let last=original;
  for(let i=1;i<=6;i++){const next=join(f.work,`sixth-store-${i}`);mkdirSync(join(next,"info"),{recursive:true});writeFileSync(join(last,"info/alternates"),`${next}\n`);last=next;}
  for(const name of readdirSync(original).filter(name=>name!=="info")){cpSync(join(original,name),join(last,name),{recursive:true});rmSync(join(original,name),{recursive:true,force:true});}
  if(ignoredSeventh)writeFileSync(join(last,"info/alternates"),join(f.root,"ignored-outside-seventh")+"\n");
  expect((await runGitRaw(f.source,["cat-file","-p","HEAD"])).stdout).toContain("seed");
  expect((await scopedTransfer(verb).invoke(`os.git.${verb}`,{remote:f.source,branch:"main"},makeCtx(f.work))).status).toBe("ok");
 });
 it("does not mistake an indented hash path for a comment",async()=>{
  const f=await fixture();writeFileSync(join(f.source,"objects/info/alternates")," #missing-object-store\n");
  await expect(checkLocalGitSource(f.source,f.work,async()=>undefined)).rejects.toThrow();
 });
 it("keeps the selector byte budget for ignored or comment-only records",async()=>{
  const f=await fixture();writeFileSync(join(f.source,"objects/info/alternates"),"#"+"x".repeat(8192));
  await expect(checkLocalGitSource(f.source,f.work,async()=>undefined)).rejects.toThrow(/complete local Git selector/);
 });
});

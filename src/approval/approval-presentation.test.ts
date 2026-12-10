import { execFileSync } from "node:child_process";
import { requireApproval } from "./dangerous-tool.js";
import { expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "./approval-gate.js";
import { withApprovalPresentation } from "./approval-presentation.js";
import { maskSecrets } from "../error-reporting/secret-detector.js";
const secret="inert-sentinel-SECRET-9876";
const present={captureMask:()=>{const known=[{label:"scenario-parameter",value:secret,exact:true}];return(text:string)=>maskSecrets(text,known);},beginWait:()=>()=>{}};
const json=(value:unknown)=>JSON.stringify(value,(_key,v)=>v instanceof Map?[...v]:v instanceof Set?[...v]:v);
it("keeps every textual field private while the policy receives the effective target",async()=>{
  let gate:ApprovalGate;const seen:unknown[]=[],real:unknown[]=[];
  gate=new ApprovalGate({emit:r=>{seen.push(r,gate.pendingRequest(r.approvalId),gate.pendingRequestForSession(r.sessionId));gate.resolve({approvalId:r.approvalId,approved:false,reason:secret});}});
  gate.setOrgPolicy(r=>{real.push(r);return null;});
  const params={approvalId:"fixed-id",sessionId:"session",tool:"fixture-"+secret,category:"other" as const,reason:secret,preview:secret,affectedResources:[secret],targetPaths:[join(tmpdir(),secret)],riskNote:secret,riskReason:secret,workdir:secret,grantKey:secret,redirectablePath:secret,commandShape:secret,commandArgv:[secret],future:{nested:[secret]}};
  const decision=await withApprovalPresentation(present,()=>gate.request(params));expect(json(real)).toContain(secret);expect(json({seen,decision,gate})).not.toContain(secret);
  const review=vi.fn(async()=>({risk:"low" as const,reason:secret}));gate.setRiskReviewer({enabled:()=>true,review});gate.setLevel(5);
  const again=await gate.request(params);expect(again.approved).toBe(false);expect(again.declinedEarlier).toBe(true);expect(review).not.toHaveBeenCalled();expect(json({again,gate})).not.toContain(secret);
});
it("keeps derived review fields and frozen nested errors private",async()=>{
  const events:unknown[]=[];let gate:ApprovalGate;gate=new ApprovalGate({emit:r=>{events.push(r);gate.resolve({approvalId:r.approvalId,approved:false});}});
  gate.setRiskReviewer({enabled:()=>true,review:async({request})=>{expect(json(request)).not.toContain(secret);return {risk:"medium",reason:secret};}});
  await withApprovalPresentation(present,()=>gate.request({sessionId:"s",tool:"browser.click",category:"browser_commit",reason:secret}));expect(json(events)).not.toContain(secret);expect(json(events)).toContain("redacted");
  const spy=vi.spyOn(gate.turnWrites,"observeSignal").mockImplementation(()=>{throw Object.freeze(Object.assign(Error(secret),{cause:Error(secret),details:{nested:secret}}));});
  const error=await withApprovalPresentation(present,()=>gate.request({sessionId:"s",tool:"browser.click",category:"browser_offsite",reason:"ordinary"})).catch(e=>e);
  spy.mockRestore();expect(error).toBeInstanceOf(Error);expect(json({message:error.message,stack:error.stack,cause:error.cause?.message,details:error.details})).not.toContain(secret);
});
it("closes a scoped wait and pending event when its emitter throws",async()=>{
  const finish=vi.fn(),closed=vi.fn();const gate=new ApprovalGate({emit:()=>{throw Error(secret);}});gate.setPendingObserver({opened:()=>{},closed});
  await expect(withApprovalPresentation({...present,beginWait:()=>finish},()=>gate.request({sessionId:"s",tool:"browser.click",category:"browser_offsite",reason:"ordinary"}))).rejects.toThrow("redacted");
  expect(finish).toHaveBeenCalledOnce();expect(closed).toHaveBeenCalledOnce();expect(gate.pendingRequestForSession("s")).toBeNull();
});
it("retains opaque denied targets across scope exit and native symlink aliases",async()=>{
  const root=mkdtempSync(join(tmpdir(),"approval paths with spaces ")),actual=join(root,secret),alias=join(root,"alias");mkdirSync(actual);writeFileSync(join(actual,"ordinary.txt"),"fixture");symlinkSync(actual,alias,process.platform==="win32"?"junction":"dir");
  try{
    let gate:ApprovalGate;gate=new ApprovalGate({emit:r=>gate.resolve({approvalId:r.approvalId,approved:false})});
    const request={sessionId:"s",tool:"os.fs.write",category:"fs_write_home" as const,reason:"ordinary",targetPaths:[join(actual,"ordinary.txt")]};
    await withApprovalPresentation(present,()=>gate.request(request));expect(json(gate)).not.toContain(secret);gate.setLevel(5);
    expect((await gate.request({...request,targetPaths:[join(alias,"ordinary.txt")]})).declinedEarlier).toBe(true);expect(gate.hasDeclinedUnder("s",[root])).toBe(true);
    expect((await gate.request({...request,targetPaths:[join(root,"different.txt")]})).approved).toBe(true);
    if(process.platform === "win32") {
      const script=join(root,"short.vbs");writeFileSync(script,'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
      const short=execFileSync("cscript.exe",["//Nologo",script,actual],{encoding:"utf8",windowsHide:true}).trim();expect(short).toContain("~");
      expect((await gate.request({...request,targetPaths:[join(short,"ordinary.txt")]})).declinedEarlier).toBe(true);
      const drive=["Y:","Z:","X:"].find(d=>!existsSync(d+"/"));expect(drive).toBeDefined();execFileSync("subst",[drive!,root]);
      try { expect((await gate.request({...request,targetPaths:[drive!+"/"+secret+"/ordinary.txt"]})).declinedEarlier).toBe(true); }
      finally {execFileSync("subst",[drive!,"/d"]);}
    }
    gate.forgetDeclinedUnder("s",[root]);expect(gate.hasDeclinedUnder("s",[root])).toBe(false);gate.forgetDeclined("s");expect((await gate.request(request)).approved).toBe(true);
  }finally{rmSync(root,{recursive:true,force:true});}
});
it("keeps the unscoped path and common text unchanged, including quote and path boundaries",async()=>{
  let gate:ApprovalGate;let shown:ApprovalRequest|undefined;const text='a/b // 1/2 react/jsx-runtime https://example.test\n"open quote C:/project/';
  gate=new ApprovalGate({emit:r=>{shown=r;}});const request=gate.request({approvalId:"id-a",sessionId:"session-a",tool:"browser.click",category:"browser_commit",reason:text,preview:text});
  expect(gate.pendingRequest("id-a")).toBe(shown);expect(shown!.preview).toBe(text);gate.resolve({approvalId:"id-a",approved:true});await request;
  const short={...present,captureMask:()=> (text:string)=>maskSecrets(text,[{label:"short",value:"a",exact:true}])};
  const pending=withApprovalPresentation(short,()=>gate.request({approvalId:"id-a",sessionId:"session-a",tool:"browser.click",category:"browser_commit",reason:text,preview:text}));
  await Promise.resolve();expect(shown!.sessionId).toBe("session-a");expect(shown!.approvalId).toBe("id-a");expect(shown!.category).toBe("browser_commit");gate.resolve({approvalId:"id-a",approved:true});await pending;
});

it("keeps concurrent ordinary approvals outside the presentation scope unchanged",async()=>{
  const seen:ApprovalRequest[]=[];const gate=new ApprovalGate({emit:r=>{seen.push(r);}});
  const scoped=withApprovalPresentation(present,()=>gate.request({approvalId:"private",sessionId:"private",tool:"browser.click",category:"browser_commit",reason:secret}));
  const ordinary=gate.request({approvalId:"ordinary",sessionId:"ordinary",tool:"browser.click",category:"browser_commit",reason:secret});
  expect(seen[0]!.reason).toContain("redacted");expect(seen[1]!.reason).toBe(secret);
  gate.resolve({approvalId:"private",approved:true});gate.resolve({approvalId:"ordinary",approved:true});await Promise.all([scoped,ordinary]);
});
it("preserves revocation receipts when a scoped auto-approval decision is redacted",async()=>{
  const root=mkdtempSync(join(tmpdir(),"approval receipt "));const signal=new AbortController().signal;let gate:ApprovalGate;
  gate=new ApprovalGate({level:1,emit:r=>{expect(r.canTurn).toBe(true);gate.resolve({approvalId:r.approvalId,approved:true,grant:"turn"});}});
  const close=gate.turnWrites.begin("parent",root,signal),request={sessionId:"parent",tool:"os.fs.write",category:"fs_write_workspace" as const,reason:"ordinary",workdir:root,targetPaths:[join(root,"a.txt")]};
  const short={...present,captureMask:()=> (text:string)=>maskSecrets(text,[{label:"short",value:"turn write grant",exact:true}])};
  try{
    await withApprovalPresentation(short,()=>gate.request(request,{signal}));
    const queued=withApprovalPresentation(short,()=>requireApproval({approvals:gate,approvalRequired:true},request,signal));
    gate.turnWrites.revoke("parent");await expect(queued).rejects.toThrow(/revoked|ended/);
  }finally{close();rmSync(root,{recursive:true,force:true});}
});

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ApprovalGate } from "./approval-gate.js";
import { requireApproval } from "./dangerous-tool.js";
import { mergePolicySources } from "../policy/policy-loader.js";
import { parsePolicyFile } from "../policy/policy-schema.js";
import { policyRuleMatch } from "../policy/policy-enforce.js";
let base: string, root: string, file: string;
beforeEach(()=>{base=realpathSync.native(mkdtempSync(join(tmpdir(),"turn write grant ")));root=join(base,"nested project");mkdirSync(root);file=join(root,"file with spaces.txt");writeFileSync(file,"ordinary input");});
afterEach(()=>rmSync(base,{recursive:true,force:true}));
const request=(path=file,sessionId="parent")=>({sessionId,tool:"os.fs.write",category:"fs_write_workspace" as const,reason:"Allow these workspace writes for this turn",workdir:root,targetPaths:[path]});
function fixture(){let prompts=0;const gate=new ApprovalGate({level:1,emit:r=>{prompts++;gate.resolve({approvalId:r.approvalId,approved:prompts===1,...(prompts===1?{grant:"turn" as const}:{})});}});return{gate,prompts:()=>prompts};}
async function granted(){const f=fixture();const controller=new AbortController();const close=f.gate.turnWrites.begin("parent",root,controller.signal);await f.gate.request(request(),{signal:controller.signal});return{...f,controller,close};}
it("creates a turn-only write grant from an explicit pending decision, allowing ordinary nested paths",async()=>{
  const f=await granted();expect(f.gate.turnWrites.covers(request(join(root,"subfolder","new file.txt")))).toBe(true);
  expect((await f.gate.request(request(join(root,"subfolder","new file.txt")))) .approved).toBe(true);
  expect(f.prompts()).toBe(1);expect(f.gate.sessionGrants("parent").categories).not.toContain("fs_write_workspace");f.close();
});
it.each([1,2,3,4,5] as const)("extends #496 at level %i without changing the existing ladder or inheriting a turn grant",async level=>{
  const f=await granted();f.gate.setLevel(level);
  expect((await f.gate.request(request())).approved).toBe(true);
  expect(f.gate.turnWrites.covers(request(file,"worker"))).toBe(false);
  f.gate.turnWrites.revoke("parent");expect(f.gate.turnWrites.covers(request())).toBe(false);
  expect((await f.gate.request(request())).approved).toBe(level>=2);f.close();
});
it("expires at close and never survives a new gate or a new turn of the same session",async()=>{
  const f=await granted();f.close();expect(f.gate.turnWrites.active("parent")).toBe(false);expect((await f.gate.request(request())).approved).toBe(false);
  const close=f.gate.turnWrites.begin("parent",root,new AbortController().signal);
  expect(f.gate.turnWrites.covers(request())).toBe(false);expect(new ApprovalGate({emit:()=>{}}).turnWrites.covers(request())).toBe(false);close();
});
it("revokes synchronously on cancellation and detaches the turn owner",async()=>{
  const f=await granted();f.controller.abort();expect(f.gate.turnWrites.covers(request())).toBe(false);
  await expect(requireApproval({approvals:f.gate,approvalRequired:true},request(),f.controller.signal)).rejects.toThrow();f.close();
});
it("refuses a dispatch already queued on a grant when revocation happens before its await resumes",async()=>{
  const f=await granted();const queued=requireApproval({approvals:f.gate,approvalRequired:true},request(),new AbortController().signal);
  f.gate.turnWrites.revoke("parent");await expect(queued).rejects.toThrow(/revoked|ended/i);
  expect((await f.gate.request(request())).approved).toBe(false);f.close();
});
it("does not inherit into Fusion or child one-shot consent and never grants shell/config operations",async()=>{
  const f=await granted();f.gate.setSessionPolicy("worker",{onPrompt:"refuse",reason:"worker cannot ask"});f.gate.followTaint("worker","parent");
  expect((await f.gate.request(request(file,"worker"))).approved).toBe(false);
  expect((await f.gate.request(request(),{requireExplicitDecision:true})).approved).toBe(false);
  for(const category of ["shell","trust_config","state_secret"] as const)expect(f.gate.turnWrites.covers({...request(),tool:"os.shell.run",category})).toBe(false);
  f.close();
});
it.each([true,false])("does not mint a turn grant from one-shot or automatic decisions (oneShot %s)",async oneShot=>{
  const gate=new ApprovalGate({level:1,emit:r=>gate.resolve({approvalId:r.approvalId,approved:true,grant:"turn",...(!oneShot?{automatic:true}:{})})});
  const close=gate.turnWrites.begin("parent",root,new AbortController().signal);
  await gate.request(request(),oneShot?{requireExplicitDecision:true}:{});expect(gate.turnWrites.covers(request())).toBe(false);close();
});
it("keeps B1 deny and taint ahead of the grant, with ordinary accepted controls",async()=>{
  const f=await granted();const policy=mergePolicySources([{status:{kind:"system",location:"fixture",state:"loaded"},file:parsePolicyFile({rules:[{action:"edit",resource:"*",effect:"deny"}]})}]);
  f.gate.setOrgPolicy(r=>policyRuleMatch(policy,r));expect((await f.gate.request(request())).approved).toBe(false);
  f.gate.setOrgPolicy(()=>null);f.gate.forgetDeclined("parent");expect((await f.gate.request(request())).approved).toBe(true);
  f.gate.setTaintReview(()=>true);f.gate.noteUntrustedContent("parent","outside text");expect((await f.gate.request(request())).approved).toBe(false);f.close();
});
it("checks all targets and native canonical scope, accepting an internal link and refusing an escape",async()=>{
  symlinkSync(root,join(base,"internal alias"),process.platform==="win32"?"junction":"dir");symlinkSync(base,join(root,"escape"),process.platform==="win32"?"junction":"dir");writeFileSync(join(base,"outside.txt"),"outside");
  const f=await granted();expect(f.gate.turnWrites.covers(request(join(base,"internal alias","file with spaces.txt")))).toBe(true);
  expect(f.gate.turnWrites.covers(request(join(root,"escape","outside.txt")))).toBe(false);
  expect(f.gate.turnWrites.covers({...request(),targetPaths:[file,join(base,"outside.txt")]})).toBe(false);f.close();
});
it("clearSessionGrants revokes both one session and all active turn grants",async()=>{
  const f=await granted();f.gate.clearSessionGrants("parent");expect(f.gate.turnWrites.covers(request())).toBe(false);f.close();
  const second=await granted();second.gate.clearSessionGrants();expect(second.gate.turnWrites.covers(request())).toBe(false);second.close();
});
it("cannot rebind an active owner and an old close cannot revoke a replacement turn",async()=>{
  const f=await granted();expect(()=>f.gate.turnWrites.begin("parent",root)).toThrow(/active/i);f.close();
  const close=f.gate.turnWrites.begin("parent",root);f.close();expect(f.gate.turnWrites.active("parent")).toBe(true);close();
});
it("does not mint a grant on an already cancelled turn even with a fresh request signal",async()=>{
  const f=fixture();const close=f.gate.turnWrites.begin("parent",root,AbortSignal.abort());
  await f.gate.request(request(),{signal:new AbortController().signal});expect(f.gate.turnWrites.covers(request())).toBe(false);close();
});
it("pins the canonical workspace before waiting and refuses a retargeted root",async()=>{
  const alias=join(base,"workspace alias");symlinkSync(root,alias,process.platform==="win32"?"junction":"dir");
  const f=fixture();const close=f.gate.turnWrites.begin("parent",alias);
  rmSync(alias);symlinkSync(base,alias,process.platform==="win32"?"junction":"dir");
  const changed={...request(join(alias,"new.txt")),workdir:alias};await f.gate.request(changed);
  expect(f.gate.turnWrites.covers(changed)).toBe(false);close();
});
it.runIf(process.platform==="win32")("uses real Windows 8.3 and case aliases for an ordinary accepted write",async()=>{
  const short=execFileSync("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",["-NoProfile","-NonInteractive","-Command",`$f=New-Object -ComObject Scripting.FileSystemObject; $f.GetFolder('${root.replaceAll("'","''")}').ShortPath`],{encoding:"utf8"}).trim();expect(short).toMatch(/~/);
  const f=await granted();expect(f.gate.turnWrites.covers(request(join(short.toUpperCase(),"FILE WITH SPACES.TXT")))).toBe(true);f.close();
});

it("refuses dangling symlinks outside the pinned workspace, including missing descendants",async()=>{
 const outside=join(base,"out");mkdirSync(outside);
 const link=join(root,"dangle");symlinkSync(join(outside,"missing"),link,process.platform==="win32"?"junction":"file");
 const directoryLink=join(root,"dangle-dir");symlinkSync(join(outside,"missing"),directoryLink,process.platform==="win32"?"junction":"dir");
 const f=await granted();
 expect(f.gate.turnWrites.covers(request(link))).toBe(false);
 expect(f.gate.turnWrites.covers(request(join(directoryLink,"child.txt")))).toBe(false);
 expect(f.gate.turnWrites.covers(request(join(root,"ordinary-new.txt")))).toBe(true);f.close();
});

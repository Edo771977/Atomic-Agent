import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { osFsReadTool } from "../tools/os/fs/fs-read.js";
import { type ToolContext } from "../tools/tool-registry.js";
import { reviewedRuleTail, withReviewedPathRule } from "./reviewed-path-rule.js";

it("shows bounded rule data after an actual matching read inside the approved turn", async () => {
  const workingDir = await realpath(await mkdtemp(join(tmpdir(),"rule-read-")));
  const scope = {id:"session", birthId:"birth", workingDir};
  const ctx = {workingDir,sessionId:scope.id,sessionBirthId:scope.birthId,stepIndex:1,signal:new AbortController().signal} as ToolContext;
  try {
    await writeFile(join(workingDir,"sample.txt"),"fixture");
    let admitted = true;
    const selection = {admitObservation: () => { if (!admitted) throw new Error("review file policy"); }, data:{source:".atomic-agent/rules/example.md",patterns:["*.txt"],body:"Example guidance."}, matches:(p:string) => p === "sample.txt"};
    await withReviewedPathRule(scope, selection, () => {}, async () => {
      expect(reviewedRuleTail(scope,8192)).toBe("");
      await osFsReadTool.run({path:"sample.txt"}, {...ctx,sessionBirthId:"other"});
      expect(reviewedRuleTail(scope,8192)).toBe("");
      await osFsReadTool.run({path:"sample.txt"},{...ctx,guest:true});
      expect(reviewedRuleTail(scope,8192)).toBe("");
      await osFsReadTool.run({path:"sample.txt",limit:1},ctx);
      expect(reviewedRuleTail(scope,8192)).toContain("Example guidance.");
      expect(reviewedRuleTail({...scope,birthId:"other"},8192)).toBe("");
      expect(reviewedRuleTail(scope,64)).toBe("");
      admitted = false;
      expect(reviewedRuleTail(scope,8192)).toBe("");
    });
    expect(reviewedRuleTail(scope,8192)).toBe("");
  } finally { await rm(workingDir,{recursive:true,force:true}); }
});
import { ApprovalGate } from "../approval/approval-gate.js";
import { buildOsFsPatchTool } from "../tools/os/fs/fs-patch.js";
import { createPatch } from "diff";
import { buildPrompt } from "../prompt/build-prompt.js";
import { createEmptySessionState } from "./session-state.js";
import { contextUsageFromPrompt } from "./context-usage.js";

it("attaches on an applied patch, keeps the stable prefix and cloud journal unchanged", async () => {
  const workingDir = await realpath(await mkdtemp(join(tmpdir(),"rule-patch-")));
  const scope = {...createEmptySessionState({id:"s",workingDir}),birthId:"born"};
  const ctx = {workingDir,sessionId:"s",sessionBirthId:"born",stepIndex:1,signal:new AbortController().signal};
  const gate = new ApprovalGate({emit: q => gate.resolve({approvalId:q.approvalId,approved:true})});
  const tool = buildOsFsPatchTool({approvals:gate,approvalRequired:true});
  const local = {session:scope,skillCatalog:[],toolDescriptors:[],capabilities:{workingDir,platform:"linux",arch:"x64",browserChannel:"chrome",hasClipboard:false,hasWmctrl:false,hasNotifications:false}} as const;
  const cloud = {...local,modelMode:{mode:"cloud",providerId:"fixture",source:"provider",modelId:"fixture"}} as const;
  try {
    await writeFile(join(workingDir,"sample.txt"),"before\n");
    const patch = createPatch("sample.txt","before\n","after\n");
    const selection = {data:{source:".atomic-agent/rules/example.md",patterns:["*.txt"],body:"Example guidance."}, matches:(p:string) => p === "sample.txt"};
    for (const input of [local,cloud]) {
      const base = buildPrompt(input);
      await withReviewedPathRule(scope, selection, () => {}, async () => {
        await writeFile(join(workingDir,"sample.txt"),"before\n");
        await tool.run({patch},ctx);
        expect(buildPrompt(input).text).toBe(base.text);
        await tool.run({patch,apply:true},ctx);
        const built = buildPrompt(input);
        expect(built.tail).toContain("Example guidance.");
        expect(built.stablePrefix).toBe(base.stablePrefix);
        expect(built.messages?.tail).toContain("Example guidance.");
        expect(built.cloudContext).toEqual(base.cloudContext);
        expect(built.tokens.projectRules).toBeGreaterThan(0);
        const usage = JSON.stringify(contextUsageFromPrompt(built));
        expect(usage).toContain("project rules");
        expect(usage).not.toContain("example.md");
      });
      expect(buildPrompt(input).text).toBe(base.text);
    }
  } finally { await rm(workingDir,{recursive:true,force:true}); }
});
import { buildOsFsWriteTool } from "../tools/os/fs/fs-write.js";
it("observes only the destination actually written after operator retargeting", async () => {
  const workingDir = await realpath(await mkdtemp(join(tmpdir(),"rule-write-")));
  const scope = {id:"session",birthId:"born",workingDir};
  const ctx = {workingDir,sessionId:"session",sessionBirthId:"born",stepIndex:1,signal:new AbortController().signal};
  try {
    let target = "other.txt";
    const gate = new ApprovalGate({emit:q => gate.resolve({approvalId:q.approvalId,approved:true,pathOverride:join(workingDir,target)})});
    const tool = buildOsFsWriteTool({approvals:gate,approvalRequired:true});
    const selection = {data:{source:"sample.md",patterns:["note.txt"],body:"Fixture."},matches:(p:string) => p === "note.txt"};
    let notices = 0;
    await withReviewedPathRule(scope,selection,() => {},async () => {
      await tool.run({path:"note.txt",content:"fixture"},ctx);
      expect(reviewedRuleTail(scope,8192)).toBe("");
      expect(notices).toBe(0);
      target = "note.txt";
      await tool.run({path:"new.txt",content:"fixture"},ctx);
      expect(reviewedRuleTail(scope,8192)).toContain("Fixture.");
      expect(notices).toBe(1);
    }, false, () => { notices++; });
  } finally { await rm(workingDir,{recursive:true,force:true}); }
});

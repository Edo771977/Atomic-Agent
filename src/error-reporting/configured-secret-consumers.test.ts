import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import JSZip from "jszip";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadDotenvFromStateDir } from "../config/load-dotenv.js";
import { clearProcessSecretsForTests, registerProcessSecret } from "./process-secrets.js";
import { knownSecretsFromEnv } from "./secret-detector.js";
import { containsSecret } from "../memory/memory-secret-guard.js";
import { LessonStore, LessonValidationError } from "../memory/lessons/lesson-store.js";
import { maskSecrets as maskReport } from "../tui/issue-report/redact.js";
import { sendPush } from "../notifications/ntfy-client.js";
import { renderVerifyRunSummary } from "../tools/verify/verify-run-summary.js";
import type { VerifyRunResult } from "../tools/verify/run-verify.js";
import { exportDatasetCommand } from "../cli/data-export-dataset.js";
import { createEmptySessionState } from "../session/session-state.js";
import { SessionStore } from "../session/session-store.js";
import { exportChat } from "../session/chat-export-render.js";
import { projectFusionArtifactEvidence } from "../tools/fusion/artifact-evidence-output.js";

const value="FourthOpaqueOwner_47nAa9Exact";
let dir:string;
const original=process.env.ATOMIC_AGENT_API_KEY;
beforeEach(()=>{clearProcessSecretsForTests();dir=mkdtempSync(join(tmpdir(),"w52-config-consumers-"));delete process.env.ATOMIC_AGENT_API_KEY;
 writeFileSync(join(dir,".env"),`ATOMIC_AGENT_API_KEY=${value}\n`);loadDotenvFromStateDir(dir);});
afterEach(()=>{clearProcessSecretsForTests();if(original===undefined)delete process.env.ATOMIC_AGENT_API_KEY;else process.env.ATOMIC_AGENT_API_KEY=original;rmSync(dir,{recursive:true,force:true});});
const chat=()=>({...createEmptySessionState({id:"s-export",workingDir:"/fixture"}),turns:[{kind:"user" as const,text:`Keep reference ${value}`,at:1},{kind:"assistant_reply" as const,text:"Acknowledged.",at:2}]});
it("offers configured-only secrets to every environment-catalog consumer without restoring the variable",()=>{
 expect(process.env.ATOMIC_AGENT_API_KEY).toBeUndefined();expect(knownSecretsFromEnv().some(secret=>secret.value===value)).toBe(true);
});
it("rejects configured-only values at the durable memory guard",()=>{expect(containsSecret(`Remember reference ${value}`)).toBe(true);});
it.each(["activation","principle"] as const)("refuses a lesson with the configured-only value in %s",field=>{
 const store=new LessonStore({dbFile:join(dir,"memory.sqlite")});try{
 let failure:unknown;try{store.create({activation:"When reviewing code",principle:"Prefer small changes",[field]:`Keep reference ${value}`,parentIds:[1]});}catch(error){failure=error;}
 expect(failure).toBeInstanceOf(LessonValidationError);expect(failure).toMatchObject({field});
 expect(store.listIndex()).toEqual([]);
 }finally{store.close();}
});
it("redacts configured-only values from issue report text",()=>{expect(maskReport(`diagnostic ${value}`)).not.toContain(value);});
it("redacts configured-only values from ntfy even with an explicit child-safe env",async()=>{
 let body="";const fetchImpl=(async(_url:unknown,init?:RequestInit)=>{body=String(init?.body);return new Response("{}",{status:200});}) as typeof fetch;
 expect(await sendPush({push:{enabled:true,server:"https://ntfy.example.test",topic:"fixture",tokenEnv:"NTFY_TOKEN"},env:{},message:{title:value,body:value},fetchImpl})).toEqual({outcome:"sent"});
 expect(body).not.toContain(value);
});
it("redacts configured-only values from verify output tails",()=>{
 const result:VerifyRunResult={kind:"command",ok:false,isolated:true,checks:[],summary:"fixture",exitCode:1,durationMs:1,stderrTail:`diagnostic ${value}`};
 expect(renderVerifyRunSummary(result)).not.toContain(value);
});
it("scrubs configured-only values from the dataset command output file",()=>{
 const store=new SessionStore({dbFile:join(dir,"sessions.sqlite")});try{store.save(chat());}finally{store.close();}
 const out=join(dir,"dataset.jsonl");expect(exportDatasetCommand(["--out",out],{stateDir:dir,write:()=>{},homeDir:"/fixture-home"})).toBe(0);
 expect(readFileSync(out,"utf8")).not.toContain(value);
});
it.each(["markdown","html","pdf","docx"] as const)("scrubs configured-only values from %s chat exports",async format=>{
 const exported=await exportChat(chat(),format);let text:string;
 if(format==="docx"){const zip=await JSZip.loadAsync(exported.body);text=(await Promise.all(Object.keys(zip.files).filter(name=>name.endsWith(".xml")).map(name=>zip.file(name)!.async("string")))).join(" ");}
 else if(format==="pdf"){const pdf=exported.body as Buffer;const raw=pdf.toString("latin1");text="";const re=/<< \/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g;for(let m=re.exec(raw);m;m=re.exec(raw)){const start=m.index+m[0].length;text+=inflateSync(pdf.subarray(start,start+Number(m[1]))).toString("latin1");}}
 else text=String(exported.body);
 expect(text.length).toBeGreaterThan(0);expect(text).not.toContain(value);
});
it("scrubs configured-only values from Fusion evidence and full-output promotion",()=>{
 const output=projectFusionArtifactEvidence({tool:"fusion.delegate",status:"ok",summary:`worker report ${value}`,details:{},truncated:false},4000);
 expect(output.summary).not.toContain(value);expect(output.fullOutput).not.toContain(value);
});

it("also refuses a registered serve owner at durable-memory boundaries without an ambient variable",()=>{
 clearProcessSecretsForTests();const release=registerProcessSecret("serve-api-key",value);
 try{expect(containsSecret(`Remember reference ${value}`)).toBe(true);}finally{release();}
});

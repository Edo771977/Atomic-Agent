import { nativeShortPath } from "../../test/helpers/windows-short-path.js";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createRunOutputSafety, createRunTokenAccounting } from "./run-output-safety.js";
let root: string;
beforeEach(()=>{root=realpathSync.native(mkdtempSync(join(tmpdir(),"run protected inputs ")));mkdirSync(join(root,"inputs"));writeFileSync(join(root,"inputs","payroll 2026.csv"),"name,amount\nAda,42\n");});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
const apiKey="sk-proj-7sxP9z4N2qW8eR6tY1uI5oA3sD0fG4hJ8kL6zX2cV9bN1mQ5";
const jwt="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSBMb3ZlbGFjZSIsImlhdCI6MTUxNjIzOTAyMn0.4f2ZQb07QjupYrs3Q4ZzoK1UGrQcvnkrJ6TyHK1H3nE";
it("masks realistic key/token values and key names while preserving ordinary counts and prose",()=>{
  const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[{label:"provider",value:apiKey,exact:true}]});
  const result=safety.project({type:"result",result:`Authorization: Bearer ${apiKey}\n${jwt}`,structuredOutput:{[apiKey]:apiKey,accessToken:jwt,promptTokens:123,completionTokens:45,text:"Build completed"}});
  const json=JSON.stringify(result);for(const value of [apiKey,jwt])expect(json).not.toContain(value);
  expect(result.structuredOutput).toMatchObject({promptTokens:123,completionTokens:45,text:"Build completed"});
});
it("masks relative protected input paths, basenames, native canonical aliases and encoded URIs in values and keys",()=>{
  symlinkSync(join(root,"inputs"),join(root,"linked inputs"),process.platform==="win32"?"junction":"dir");
  const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
  safety.notePaths([join("linked inputs","payroll 2026.csv")]);
  const relative="inputs/payroll 2026.csv", full=join(root,"inputs","payroll 2026.csv");
  const json=JSON.stringify(safety.project({type:"result",result:`${relative}\n${pathToFileURL(full).href}\npayroll 2026.csv`,[relative]:{path:relative}}));
  for(const name of [relative,"payroll 2026.csv","payroll%202026.csv"])expect(json).not.toContain(name);
  expect(safety.project({type:"message",text:"ordinary explanation"}).text).toBe("ordinary explanation");
});
it("preserves ordinary tool paths and prose without treating model arguments as protected input",()=>{
  const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
  expect(safety.project({type:"tool_call",args:{path:"src/app.ts",input:"README.md",source:"Node.js"}})).toEqual({type:"tool_call",args:{path:"src/app.ts",input:"README.md",source:"Node.js"}});
  expect(safety.project({type:"result",result:"7.5 + 2 = 9.5, see README.md (Node.js) in the src folder"}).result).toBe("7.5 + 2 = 9.5, see README.md (Node.js) in the src folder");
});
it("refreshes credentials at each projection and never mutates the raw input object",()=>{
  const known: {label:string;value:string;exact:true}[]=[];
  const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>known});
  const raw={type:"message",text:"opaque-password-49qz82"};
  known.push({label:"rotated",value:raw.text,exact:true});expect(safety.project(raw).text).not.toBe(raw.text);
  expect(raw.text).toBe("opaque-password-49qz82");
});
it("keeps more than 2048 explicitly protected inputs without failing the run or dropping earlier names",()=>{
  const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
  safety.notePaths(Array.from({length:2100},(_,i)=>`inputs/private-${i}.csv`));
  expect(safety.available).toBe(true);
  const result=safety.project({type:"result",result:"inputs/private-0.csv inputs/private-2099.csv"});
  expect(result).not.toHaveProperty("isError");expect(result.result).not.toContain("private-");
});
it.runIf(process.platform==="win32")("masks real 8.3, case, junction and long-name forms of the same protected input",()=>{
  const short=nativeShortPath(join(root,"inputs","payroll 2026.csv"));
  expect(short).toMatch(/~/);const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});safety.notePaths([short]);
  const json=JSON.stringify(safety.project({type:"result",result:short.toUpperCase(),basename:"payroll 2026.csv",relative:"inputs/payroll 2026.csv"}));
  expect(json).not.toMatch(/payroll|PAYROL~|private inputs/i);
});
it("adds each reported turn once and leaves unknown usage explicit",()=>{
  const usage=createRunTokenAccounting();expect(usage.snapshot()).toBeNull();
  usage.add({promptTokens:23,completionTokens:7});usage.add({promptTokens:11,completionTokens:3});
  expect(usage.snapshot()).toEqual({promptTokens:34,completionTokens:10,reportedTurns:2,unreportedTurns:0,complete:true});
  usage.add(undefined);expect(usage.snapshot()).toMatchObject({promptTokens:34,unreportedTurns:1,complete:false});
  const unknown=createRunTokenAccounting();unknown.add(undefined);expect(unknown.snapshot()).toMatchObject({promptTokens:null,completionTokens:null,complete:false});
});
it.each([-1,Infinity,NaN,1.5,Number.MAX_SAFE_INTEGER+1])("never reports invalid token counts as zero or successful usage: %s",bad=>{
  const usage=createRunTokenAccounting();usage.add({promptTokens:bad,completionTokens:2});
  expect(usage.snapshot()).toMatchObject({promptTokens:null,completionTokens:null,unreportedTurns:1,complete:false});
});
it("marks aggregate safe-integer overflow unknown",()=>{
  const usage=createRunTokenAccounting();usage.add({promptTokens:Number.MAX_SAFE_INTEGER,completionTokens:1});usage.add({promptTokens:1,completionTokens:1});
  expect(usage.snapshot()).toMatchObject({promptTokens:null,complete:false});
});

it("preserves an extensionless basename while masking its protected path spellings",()=>{
 const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
 safety.notePaths(["inputs/private payroll"]);
 const full=join(root,"inputs","private payroll");
 expect(safety.project({type:"result",result:"private payroll"}).result).toBe("private payroll");
 for(const form of ["inputs/private payroll",full,pathToFileURL(full).href,encodeURIComponent("inputs/private payroll")]){
   expect(safety.project({type:"result",result:form}).result).not.toContain("payroll");
 }
});
it("projects a large nested MCP event without failing the run",()=>{
 const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
 let nested:unknown={path:"src/app.ts"};for(let i=0;i<20;i++)nested={child:nested};
 const event=safety.project({type:"tool_call",args:{nested,rows:Array.from({length:11000},(_,i)=>({id:i}))}});
 expect(safety.available).toBe(true);expect(event).toHaveProperty("args");expect(JSON.parse(JSON.stringify(event)).type).toBe("tool_call");
});

it("third correction: state directories never mask common words or relative tool paths",()=>{
 const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
 safety.notePaths(["auth","logbook","mcp-oauth","whatsapp-auth","installed","project-decisions","prompt-cache","usage-history-write"].map(name=>join(root,"state",name)+sep));
 const text="Use auth headers; check logbook; plugins installed; project-decisions; prompt-cache; usage-history-write; Auth AUTH";
 expect(safety.project({type:"result",result:text}).result).toBe(text);
 expect(safety.project({type:"tool_call",args:{path:"src/auth/x.ts"}})).toEqual({type:"tool_call",args:{path:"src/auth/x.ts"}});
});
it("third correction: generic dotted basenames remain prose while protected full paths are masked",()=>{
 const safety=createRunOutputSafety({workingDir:root,knownSecrets:()=>[]});
 safety.notePaths([join(root,"protected","README.md"),join(root,"protected","config.json")]);
 expect(safety.project({type:"result",result:"Read README.md and config.json"}).result).toBe("Read README.md and config.json");
 expect(JSON.stringify(safety.project({type:"result",result:join(root,"protected","README.md")}))).not.toContain("README.md");
});

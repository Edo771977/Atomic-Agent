import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadOutputSchema, settleStructuredAnswer } from "./run-output-schema.js";
import { parseRunArgs } from "./run-agent.js";
let base: string, root: string;
beforeEach(() => { base=realpathSync.native(mkdtempSync(join(tmpdir(),"output schema "))); root=join(base,"nested project");mkdirSync(root); });
afterEach(() => rmSync(base,{recursive:true,force:true}));
const schema={type:"object",properties:{count:{type:"integer"}},required:["count"],additionalProperties:false};
it("parses a single bounded output schema flag without changing approval",()=>{
  expect(parseRunArgs(["--output-schema",JSON.stringify(schema)])).toMatchObject({outputSchema:JSON.stringify(schema),noApproval:false});
  for(const args of [["--output-schema"],["--output-schema","--json"],["--output-schema","a","--output-schema","b"]])expect(parseRunArgs(args)).toHaveProperty("error");
});
it("loads inline schemas and ordinary nested file paths with spaces",()=>{
  expect(loadOutputSchema(JSON.stringify(schema),root)).toEqual({ok:true,schema});
  writeFileSync(join(root,"response schema.json"),JSON.stringify(schema));
  expect(loadOutputSchema("response schema.json",root)).toEqual({ok:true,schema});
});
it("accepts a symlink inside the project, refuses canonical escape, and rejects nonregular input",()=>{
  writeFileSync(join(root,"schema.json"),JSON.stringify(schema));writeFileSync(join(base,"outside.json"),JSON.stringify(schema));
  symlinkSync(root,join(root,"alias"),process.platform==="win32"?"junction":"dir");
  symlinkSync(base,join(root,"escape"),process.platform==="win32"?"junction":"dir");
  expect(loadOutputSchema(join("alias","schema.json"),root)).toEqual({ok:true,schema});
  expect(loadOutputSchema(join("escape","outside.json"),root)).toMatchObject({ok:false});
  expect(loadOutputSchema(".",root)).toMatchObject({ok:false});
});
it.each(["null","[]",'{"$ref":"https://example.com/a"}',"{broken",'{"type":"unknown"}'])("refuses unsupported or malformed schema: %s",value=>{
  expect(loadOutputSchema(value,root)).toMatchObject({ok:false});
});
it("bounds schema bytes and depth before validation",()=>{
  expect(loadOutputSchema(JSON.stringify({description:"a".repeat(17000)}),root)).toMatchObject({ok:false});
  writeFileSync(join(root,"large.json")," ".repeat(17000));
  expect(loadOutputSchema("large.json",root)).toMatchObject({ok:false});
  let deep: unknown={type:"integer"}; for(let i=0;i<40;i++)deep={type:"array",items:deep};
  expect(loadOutputSchema(JSON.stringify(deep),root)).toMatchObject({ok:false});
});
it("validates strict JSON without prose, fences, coercion or inventing values",()=>{
  expect(settleStructuredAnswer('{"count":2}',schema)).toEqual({ok:true,value:{count:2}});
  for(const text of [null,"","prose {\"count\":2}",'```json\n{"count":2}\n```','{"count":"2"}','{"count":2,"extra":true}'])expect(settleStructuredAnswer(text,schema)).toMatchObject({ok:false});
});
it.runIf(process.platform==="win32")("accepts native Windows 8.3 and case aliases of a schema in scope",()=>{
  writeFileSync(join(root,"schema.json"),JSON.stringify(schema));
  const short=execFileSync("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",["-NoProfile","-NonInteractive","-Command",`$f=New-Object -ComObject Scripting.FileSystemObject; $f.GetFolder('${root.replaceAll("'","''")}').ShortPath`],{encoding:"utf8"}).trim();
  expect(short).toMatch(/~/);expect(loadOutputSchema(join(short.toUpperCase(),"SCHEMA.JSON"),root)).toEqual({ok:true,schema});
});

it("accepts 2500 integers without applying the schema node budget to the answer",()=>{
 const value=Array.from({length:2500},(_,i)=>i);
 expect(settleStructuredAnswer(JSON.stringify(value),{type:"array",items:{type:"integer"}})).toEqual({ok:true,value});
});
it("accepts 600 complete rows under the answer byte ceiling",()=>{
 const value=Array.from({length:600},(_,id)=>({id,name:"ordinary row "+id,ok:true}));
 const schema={type:"array",items:{type:"object",properties:{id:{type:"integer"},name:{type:"string"},ok:{type:"boolean"}},required:["id","name","ok"],additionalProperties:false}};
 expect(settleStructuredAnswer(JSON.stringify(value),schema)).toEqual({ok:true,value});
});
it("bounds answer bytes and checks depth iteratively, independently of schema limits",()=>{
 let value:unknown=1;for(let i=0;i<100;i++)value=[value];
 expect(settleStructuredAnswer(JSON.stringify(value),{})).toEqual({ok:true,value});
 for(let i=0;i<200;i++)value=[value];
 expect(settleStructuredAnswer(JSON.stringify(value),{})).toMatchObject({ok:false});
 expect(settleStructuredAnswer(JSON.stringify("x".repeat(4*1024*1024)),{type:"string"})).toMatchObject({ok:false});
});

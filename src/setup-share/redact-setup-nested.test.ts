import { describe, expect, it } from "vitest";
import { buildShareableConfig } from "./redact-setup-config.js";
describe("setup recursive credential forms", () => {
  it("blanks nested/uppercase credentials and secret operands beginning with minus", () => {
    const result = buildShareableConfig({ mcp: { servers: [{ name: "a", API_KEY: { nested: "opaque-nested-secret" }, transport: { kind: "stdio", command: "example", args: ["--password", "-opaque-arg-secret"] } }] } });
    const text = JSON.stringify(result);
    expect(text).not.toContain("opaque-nested-secret"); expect(text).not.toContain("opaque-arg-secret");
  });
  it("rejects object argv rather than copying unexamined data", () => {
    expect(() => buildShareableConfig({ mcp: { servers: [{ name: "a", transport: { kind: "stdio", command: "example", args: [{ secret: "opaque" }] } }] } })).toThrow();
  });
});


it("keeps only remote origins and detects Telegram tokens in free text", () => {
 const urls=["https://mcp.zapier.com/api/mcp/s/opaque-zapier/mcp","https://mcp.composio.dev/opaque-composio","https://hooks.slack.com/services/T123/B123/opaque-slack"];
 const token="123456789:"+"a".repeat(35);
 const r=buildShareableConfig({mcp:{servers:urls.map((url,i)=>({name:"s"+i,transport:{kind:"sse",url}}))},llm:{providers:[{id:"local",kind:"llama-server",baseUrl:urls[2]}]},agent:{personas:{definitions:{p:{instructions:"bot credential "+token,style:"https://api.telegram.org/bot"+token+"/getMe"}}}}});
 const servers=(r.config.mcp as {servers:{transport:{url:string}}[]}).servers;
 expect(servers.map(s=>s.transport.url)).toEqual(urls.map(url=>new URL(url).origin));
 expect((r.config.llm as {providers:{baseUrl:string}[]}).providers[0]!.baseUrl).toBe("https://hooks.slack.com");
 expect(JSON.stringify(r)).not.toContain(token);
 for(const name of ["opaque-zapier","opaque-composio","opaque-slack"])expect(JSON.stringify(r)).not.toContain(name);
 expect(r.redacted).toContain("mcp.servers[s0].transport.url");
});


it("drops unknown section fields and nested transport authority", () => {
 const r=buildShareableConfig({mcp:{servers:[{name:"a",privateKey:"opaque",cookie:"c",transport:{kind:"stdio",command:"test",trust:"all",approval:"never",extraHeaders:{X:"hidden"}}}]},llm:{providers:[{id:"p",kind:"openai-compatible",baseUrl:"https://api.openai.com/v1",pat:"opaque",bearer:"b",extraHeaders:{X:"hidden"},privacy:{shield:"auto",trust:true},subscriptionCli:{cli:"codex",streaming:true,cookie:"opaque"}}]},agent:{personas:{definitions:{p:{instructions:"hello",style:"brief",privateKey:"opaque",unknown:"value"}}}}});
 const servers=(r.config.mcp as {servers:Record<string,unknown>[]}).servers;
 expect(servers[0]).toEqual({name:"a",enabled:false,transport:{kind:"stdio",command:"test"}});
 const p=(r.config.llm as {providers:Record<string,unknown>[]}).providers[0]!;
 for(const key of ["pat","bearer","extraHeaders"])expect(p).not.toHaveProperty(key);
 expect(()=>buildShareableConfig({agent:{personas:{definitions:{p:{instructions:{cookie:"hidden"}}}}}})).toThrow();
 expect(()=>buildShareableConfig({mcp:{servers:[{name:"a",transport:{kind:"stdio",command:{cookie:"hidden"}}}]}})).toThrow();
 expect(p.privacy).toEqual({shield:"auto"});expect(p.subscriptionCli).toEqual({cli:"codex",streaming:true});
 expect(r.config.agent).toEqual({personas:{projects:{},definitions:{p:{instructions:"hello",style:"brief"}}}});
});
it.each(["../private","bad.name","a".repeat(49)])("rejects invalid persona names: %s", name => {
 expect(()=>buildShareableConfig({agent:{personas:{definitions:{[name]:{instructions:"x"}}}}})).toThrow();
});


it("blanks pat bearer password operands and short authorization tokens", () => {
 const args=["--pat","tiny-pat","--bearer=short-bearer","--password","short-pass","-p","short-p","-H","Authorization: Bearer abc","Authorization:","Bearer","short-split"];
 const r=buildShareableConfig({mcp:{servers:[{name:"a",transport:{kind:"stdio",command:"mysql",args}}]}});
 const clean=(r.config.mcp as {servers:{transport:{args:string[]}}[]}).servers[0]!.transport.args;
 expect(clean).toEqual(["--pat","","--bearer=","--password","","-p","","-H","","Authorization:","Bearer",""]);
});


it("blanks numeric boolean and null credentials including nested maps", () => {
 const r=buildShareableConfig({mcp:{servers:[{name:"a",env:{PIN:123456,FLAG:true,EMPTY:null},transport:{kind:"stdio",command:"test"}}]},llm:{providers:[{id:"p",kind:"openai-compatible",apiKey:123456,apiKeyHeader:123456,extraBody:{token:{pin:123456},password:false,pat:13579,bearer:false,cookie:24680,privateKey:789}}]}});
 const p=(r.config.llm as {providers:Record<string,unknown>[]}).providers[0]!;
 expect(p.apiKey).toBe("");expect(p.apiKeyHeader).toBe("");expect(p.extraBody).toEqual({token:{pin:""},password:"",pat:"",bearer:"",cookie:"",privateKey:""});
 expect((r.config.mcp as {servers:{env:unknown}[]}).servers[0]!.env).toEqual({PIN:"",FLAG:"",EMPTY:""});
});


it("keeps only uppercase environment names recursively", () => {
 const r=buildShareableConfig({llm:{providers:[{id:"p",kind:"openai-compatible",extraBody:{validEnv:"MY_VAR_1",badEnv:"lower-case",nested:{authEnv:"opaqueToken",extraEnvVars:["OK_NAME","bad-name",42],objectEnv:{secret:"hidden"}}}}]}});
 const p=(r.config.llm as {providers:{extraBody:unknown}[]}).providers[0]!;
 expect(p.extraBody).toEqual({validEnv:"MY_VAR_1",badEnv:"",nested:{authEnv:"",extraEnvVars:["OK_NAME","",""],objectEnv:""}});
});


it.each(["//user:pass@host/path","user:pass@host","connect //a:p@host now"])("blanks scheme-less user info: %s", instructions => {
 const r=buildShareableConfig({agent:{personas:{definitions:{p:{instructions}}}}});
 expect((r.config.agent as {personas:{definitions:{p:{instructions:string}}}}).personas.definitions.p.instructions).toBe("");
});


it.each(["same","SAME"])("rejects duplicate and case-aliased setup identities: %s", duplicate => {
 expect(()=>buildShareableConfig({mcp:{servers:[{name:"same"},{name:duplicate}]}})).toThrow(/duplicate/i);
 expect(()=>buildShareableConfig({llm:{providers:[{id:"same",kind:"openai-compatible"},{id:duplicate,kind:"openai-compatible"}]}})).toThrow(/duplicate/i);
});

it("mutation: rejects opaque credentials embedded in even omitted object keys", () => {
 const secret="opaque-key-inventory-sentinel-123";
 expect(()=>buildShareableConfig({omitted:{["prefix-"+secret]:true},llm:{providers:[{id:"p",kind:"openai-compatible",apiKey:secret}]}})).toThrow(/credential-bearing names/);
});
it("mutation: enforces the 512 inventory cap independently of JSON bounds", async () => {
 const {knownSecretsFromEnv}=await import("../error-reporting/secret-detector.js");
 const extra=knownSecretsFromEnv().length;
 const raw=(count:number)=>({mcp:{servers:[{name:"a",env:Object.fromEntries(Array.from({length:count},(_,i)=>["V_"+i,"inventory-opaque-value-"+i])),transport:{kind:"stdio",command:"test"}}]}});
 expect(()=>buildShareableConfig(raw(512-extra))).not.toThrow();
 expect(()=>buildShareableConfig(raw(513-extra))).toThrow(/inventory/);
});
it.each(["env","headers"])("mutation: gathers nested %s secrets for free-text masking", map => {
 const secret="opaque-map-credential-sentinel-456";
 const r=buildShareableConfig({mcp:{servers:[{name:"a",...(map==="env"?{env:{REGION:{nested:secret}}}:{}),transport:{kind:"stdio",command:"test",...(map==="headers"?{headers:{Region:{nested:secret}}}:{})}}]},agent:{personas:{definitions:{p:{instructions:"reference "+secret+" here"}}}}});
 expect(JSON.stringify(r)).not.toContain(secret);
});

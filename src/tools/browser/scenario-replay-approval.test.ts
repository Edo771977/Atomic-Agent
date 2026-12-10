import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { runWithApprovalLedger, type ToolApprovalRecord } from "../../approval/approval-ledger.js";
import { approvalRequestPayload } from "../../sidecar/approval-payload.js";
import { ApprovalBridge } from "../../channels/telegram/approval-bridge.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { policyCallAsks, policyCallRefusal } from "../../policy/policy-enforce.js";
import { activePolicy, installPolicy } from "../../policy/policy-active.js";
import { mergePolicySources } from "../../policy/policy-loader.js";
import { parsePolicyFile } from "../../policy/policy-schema.js";
import { createReadTargetCheck } from "../read-scope/confine-reads.js";
import type { ToolContext } from "../tool-registry.js";
import { createScenarioStore } from "./scenario-store.js";
import { PlaywrightBackend } from "./playwright-backend.js";
import { createScenarioReplay, type ScenarioReplayDependencies } from "./scenario-replay.js";

const secret = "inert-sentinel-SECRET-9876";
let root:string, server:Server, url:string, gate:ApprovalGate, backend:PlaywrightBackend, deps:ScenarioReplayDependencies, ctx:ToolContext;
let requests:ApprovalRequest[], exposed:unknown[], trace:unknown[], ledger:ToolApprovalRecord[], mode:string, deny:boolean, nextHits:number, delay:number;
let childCreated:(child:PlaywrightBackend)=>void;
const snapshot = (value:unknown) => JSON.stringify(value,(_key,v)=>v instanceof Map?[...v]:v instanceof Set?[...v]:v);
beforeEach(async()=>{
  root=realpathSync.native(mkdtempSync(join(tmpdir(),"replay approval città ")));mkdirSync(join(root,"state"));
  requests=[];exposed=[];trace=[];ledger=[];mode="query";deny=false;nextHits=0;delay=0;childCreated=()=>{};
  server=createServer(async(req,res)=>{
    res.setHeader("Content-Type","text/html");const here=new URL(req.url!,url);
    if(here.pathname==="/")res.end('<form action="/done"><label>City<input name="c"></label><button>Send</button></form>');
    else if(here.pathname==="/done"){
      let c=here.searchParams.get("c")??"";if(req.method==="POST"){let body="";for await(const chunk of req)body+=chunk;c=new URLSearchParams(body).get("c")??c;}
      const suffix=mode==="path"?"/x/"+c+"/y":mode==="fragment"?"/next#c="+c:mode==="plain"?"/next?ordinary=city":"/next?c="+c;
      res.end('<a href="'+url.replace("127.0.0.1","localhost").replace(/\/$/,"")+suffix+'">Next</a>');
    }else{if(here.pathname==="/next"||here.pathname.startsWith("/x/"))nextHits++;res.end("Ordinary destination");}
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));url=`http://127.0.0.1:${(server.address() as {port:number}).port}/`;
  ctx={workingDir:root,sessionId:"replay",stepIndex:0,signal:new AbortController().signal};
  gate=new ApprovalGate({level:1,emit:request=>{
    requests.push(request);exposed.push(approvalRequestPayload(request,gate),gate.pendingRequest(request.approvalId),gate.pendingRequestForSession(ctx.sessionId));
    void (async()=>{
      const api={sendMessage:vi.fn(async(...args:unknown[])=>{exposed.push(args);return {message_id:1};}),sendTextDocument:vi.fn(async(...args:unknown[])=>{exposed.push(args);return {message_id:2};}),editMessageText:vi.fn(async()=>{}),answerCallbackQuery:vi.fn(async()=>{})};
      const bridge=new ApprovalBridge({api:api as never,approvals:gate,captureGrantContext:()=>()=>true,ownerUserId:42,logger:new StructuredLogger({level:"warn",sinks:[]}),schedule:()=>()=>{}});
      // Exercise both real serializers, including the complete .txt preview, without a network sender.
      await bridge.dispatch({...request,preview:(request.preview??"")+"\nordinary text".repeat(400)},42);
      if(delay&&["browser_commit","browser_secret"].includes(request.category))await new Promise(r=>setTimeout(r,delay));
      gate.resolve({approvalId:request.approvalId,approved:!(deny&&request.category==="browser_offsite"),reason:deny?"declined "+secret:undefined});
    })();
  }});
  gate.setPendingObserver({opened:request=>{exposed.push(request);},closed:id=>{exposed.push({closed:id});}});
  const dangerous={approvals:gate,approvalRequired:true},checkRead=createReadTargetCheck({grantedDirs:()=>[],approvals:dangerous,readScope:()=>"working-dir"});
  const store=createScenarioStore({stateDir:()=>join(root,"state"),memoryEnabled:()=>true,readRoots:()=>[root],protectedInputs:()=>[],checkRead,approval:dangerous});
  backend=new PlaywrightBackend({userDataDir:join(root,"browser"),noSandbox:process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX==="1",channel:"chrome",headless:true,launchTimeoutMs:15000});
  const open=backend.createScenarioReplaySession.bind(backend);vi.spyOn(backend,"createScenarioReplaySession").mockImplementation(async signal=>{const child=await open(signal);childCreated(child);return child;});
  deps={store,backend,dangerous,checkRead,policy:{allowedDomains:["127.0.0.1"],blockedDomains:[]},dispatchGuard:(name,args)=>{trace.push([name,{...args}]);return null;},onDispatch:(name,args)=>{trace.push([name,{...args}]);},onUntrustedOutput:()=>{},requestParameter:async()=>secret};
});
afterEach(async()=>{installPolicy(null);await backend.shutdown();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});vi.restoreAllMocks();},30000);
async function trusted(steps?:unknown[]){await deps.store.save(JSON.stringify({version:1,name:"ordinary",createdAt:"2026-12-01T10:00:00.000Z",params:[{name:"credential",secret:true}],steps:steps??[{kind:"navigate",url},{kind:"type",target:{role:"textbox",name:"City"},param:"credential"},{kind:"click",target:{role:"button",name:"Send"}},{kind:"click",target:{role:"link",name:"Next"}}]}),ctx);await deps.store.trust("ordinary",ctx);requests.length=0;exposed.length=0;}
function safe(result:unknown){expect(snapshot({requests,exposed,trace,ledger,result,gate})).not.toContain(secret);}

it.each(["query","fragment","path","plain"])("third correction redacts URL %s through every approval serializer",async kind=>{
  mode=kind;await trusted();const result=await runWithApprovalLedger(ledger,()=>createScenarioReplay(deps).run("ordinary",ctx));
  expect(result.completed).toBe(4);expect(nextHits).toBeGreaterThan(0);const prompt=requests.find(r=>r.category==="browser_offsite")!;expect(prompt).toBeDefined();
  if(kind==="plain")expect(prompt.preview).toBe(url.replace("127.0.0.1","localhost")+"next?ordinary=city");else expect(prompt.preview).toContain("redacted");safe(result);
},30000);
it("third correction redacts http_write for an allowed external POST form",async()=>{
  deps.policy={...deps.policy,allowedDomains:[...deps.policy.allowedDomains,"localhost"],urlDataGuard:"strict"};
  childCreated=child=>{const type=child.type.bind(child);vi.spyOn(child,"type").mockImplementation(async args=>{const result=await type(args);const context=(child as unknown as {context:import("playwright-core").BrowserContext}).context;await context.pages()[0]!.evaluate(action=>{const form=(globalThis as unknown as {document:{querySelector:(selector:string)=>{method:string;action:string}}}).document.querySelector("form");form.method="post";form.action=action;},url.replace("127.0.0.1","localhost")+"done?c="+secret);return result;});};
  await trusted();const result=await createScenarioReplay(deps).run("ordinary",ctx);expect(requests.some(r=>r.category==="http_write"&&r.preview?.includes("redacted"))).toBe(true);safe(result);
},30000);
it.each(["ask","deny"] as const)("third correction evaluates organization %s on the real secret target",async effect=>{
  installPolicy(mergePolicySources([{status:{kind:"system",location:join(root,"inert-policy.json"),state:"loaded"},file:parsePolicyFile({rules:[{action:"webfetch",resource:url.replace("127.0.0.1","localhost")+"next?c="+secret,effect}]})}]));
  expect(effect==="ask"?policyCallAsks(activePolicy(),"os.web.fetch",{url:url.replace("127.0.0.1","localhost")+"next?c="+secret}):policyCallRefusal(activePolicy(),"os.web.fetch",{url:url.replace("127.0.0.1","localhost")+"next?c="+secret})!==null).toBe(true);
  await trusted();const result=await createScenarioReplay(deps).run("ordinary",ctx).catch(error=>({error:String(error)}));
  if(effect==="ask")expect(requests.some(r=>r.category==="http"&&r.affectedResources?.some(r=>r.includes("redacted")))).toBe(true);else{expect(result).toHaveProperty("error");expect(nextHits).toBe(0);}safe(result);
},30000);
it("third correction keeps the masked denial stable with smart approval low",async()=>{
  deny=true;await trusted();const run=()=>createScenarioReplay(deps).run("ordinary",ctx).catch(error=>({error:String(error)}));
  const first=await run();expect(first).toHaveProperty("error");safe(first);const count=requests.filter(r=>r.category==="browser_offsite").length;
  gate.setRiskReviewer({enabled:()=>true,review:async()=>({risk:"low",reason:secret})});
  const outside=await gate.request({sessionId:ctx.sessionId,tool:"browser.click",category:"browser_offsite",reason:"localhost is not in browser.allowedDomains",preview:url.replace("127.0.0.1","localhost")+"next?c="+secret,affectedResources:["localhost"]});
  expect(outside.approved).toBe(false);expect(outside.declinedEarlier).toBe(true);const again=await runWithApprovalLedger(ledger,run);expect(again).toHaveProperty("error");expect(requests.filter(r=>r.category==="browser_offsite")).toHaveLength(count);expect(nextHits).toBe(0);safe(again);
},30000);
it.each([false,true])("third correction excludes human approval time, password=%s",async password=>{
  await backend.ensureReady();deps.totalMs=2000;delay=2200;
  if(password){server.removeAllListeners("request");server.on("request",(_req,res)=>{res.setHeader("Content-Type","text/html");res.end('<label>City<input type="password"></label>');});}
  await trusted([{kind:"navigate",url},{kind:"type",target:{role:"textbox",name:"City"},param:"credential",pressEnter:!password}]);
  expect((await createScenarioReplay(deps).run("ordinary",ctx)).completed).toBe(2);
},30000);

it("third correction bounds an unanswered approval without closing the agent browser",async()=>{
  await backend.navigate({url:url+"agent"});deps.parameterInputMs=50;delay=200;await trusted([{kind:"navigate",url},{kind:"type",target:{role:"textbox",name:"City"},param:"credential",pressEnter:true}]);
  await expect(createScenarioReplay(deps).run("ordinary",ctx)).rejects.toThrow(/cancelled|time limit/i);expect(gate.pendingRequestForSession(ctx.sessionId)).toBeNull();
  expect(await backend.currentUrl()).toBe(url+"agent");
},30000);

/** Disposable runtime, real local vision, simulated chat. Never print captured data. */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import type { ClientRequest } from "node:http";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { checkBytes, checkProvider, checkSession, checkSymbols, checkTrace, type Sent } from "./privacy.js";

assert.ok(process.env.ATOMIC_AGENT_VISION_E2E === "1" && process.env.TSX_DISABLE_CACHE === "1");
function directory(name: string) {
  const value = process.env[name];
  if (!value || !isAbsolute(value)) throw Error("Missing test directory " + name);
  return value;
}
const state = directory("ATOMIC_AGENT_STATE_DIR");
const scratch = directory("V_PRIVATE_TEMP");
assert.ok(scratch === (process.env.TMPDIR ?? process.env.TEMP));
const project = directory("V_CORPUS");
const weights = directory("V_MODELS");
const data = directory("V_DATA");
const marker = "Officina";
const phase = process.argv[2];
const modelPath = join(weights, "Qwen3VL-4B-Instruct-Q4_K_M.gguf");
const mmprojPath = join(weights, "mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf");
const forbidden: (string | Buffer)[] = ["Transcribe only the visible text", "Interdit au public"];
for (const path of [modelPath, mmprojPath, join(data,"vision","b13494")])
  forbidden.push(path, JSON.stringify(path).slice(1,-1));

function pixels(bytes: Buffer) {
  const encoded = bytes.toString("base64");
  for (const at of [128, 512, Math.floor(encoded.length/2)]) {
    if (at + 64 <= encoded.length) forbidden.push(encoded.slice(at, at+64));
    if (at + 48 <= bytes.length) forbidden.push(bytes.subarray(at, at+48));
  }
}

function inspect(sent?: Sent) {
  let session = false, trace = false;
  function walk(dir: string) {
    for (const item of readdirSync(dir, {withFileTypes:true})) {
      const file = join(dir, item.name);
      if (item.isDirectory()) { walk(file); continue; }
      assert.ok(item.isFile(), "Unverified entry");
      const bytes = readFileSync(file);
      let allowed = 0;
      if (sent && file === join(state, "sessions.sqlite")) {
        const db = new DatabaseSync(file, {readOnly:true});
        try {
          const row = db.prepare("SELECT payload FROM sessions WHERE id = ?").get(sent.sessionId);
          assert.ok(typeof row?.payload === "string");
          checkSession(JSON.parse(row.payload), sent);
          for (const table of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
            const name = String(table.name).replaceAll('"','""');
            for (const record of db.prepare('SELECT * FROM "' + name + '"').iterate()) {
              for (const [field, value] of Object.entries(record)) {
                if (name === "sessions" && record.id === sent.sessionId && field === "payload") continue;
                checkBytes(value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(String(value)), [marker]);
              }
            }
          }
        } finally { db.close(); }
        // SQLite can retain multiple identical serialized messages on old pages.
        allowed = bytes.toString().split(JSON.stringify(sent.message)).length - 1;
        assert.ok(allowed >= 1, "Missing serialized message");
        session = true;
      } else if (sent && file === join(state, "traces", sent.sessionId + ".ndjson")) {
        const events = bytes.toString().trim().split("\n").map(line => JSON.parse(line));
        checkTrace(events, sent);
        allowed = 2;
        trace = true;
      }
      checkBytes(bytes, forbidden, marker, allowed);
    }
  }
  walk(state);
  walk(scratch);
  assert.ok(!sent || (session && trace), "Missing session or trace");
}

interface Snapshot { keys: string[]; sent?: Sent; symbols?: string }
async function matrix() {
  const home = mkdtempSync(join(state, "vision-"));
  const tmp = mkdtempSync(join(scratch, "vision-"));
  let snapshot: Snapshot = {keys: []};
  for (const mode of ["success","restart","failure","restart","cancel","restart","symbols","send","sent"]) {
    const child = fork(fileURLToPath(import.meta.url), [mode], {
      env: {...process.env, ATOMIC_AGENT_STATE_DIR:home, V_PRIVATE_TEMP:tmp, TMPDIR:tmp, TEMP:tmp, TMP:tmp},
      stdio:["ignore","ignore","ignore","ipc"],
    });
    let completed = false;
    await new Promise<void>((resolve, reject) => {
      child.on("message", (m: {snapshot?:Snapshot; status:string}) => {
        if (m.snapshot) { snapshot = m.snapshot; completed = true; }
        console.log(mode, m.status);
      });
      child.once("error", reject);
      child.once("exit", code => code === 0 && completed ? resolve() : reject(Error("Failed phase " + mode)));
      child.send(snapshot);
    });
  }
}

async function run() {
  const snapshot = await new Promise<Snapshot>(resolve => process.once("message", resolve));
  forbidden.push(...snapshot.keys);
  if (snapshot.symbols) forbidden.push(snapshot.symbols, JSON.stringify(snapshot.symbols).slice(1,-1));
  const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  const manifest = readFileSync(join(project,"refs.json"));
  assert.ok(sha(manifest) === "beedbbb2587dd81e06f795d899b74f9ee423487ad59e38a9701b1b77654fa8bf");
  const refs = JSON.parse(manifest.toString());
  const { getConfig, USER_CONFIG_DEFAULTS, writeUserConfigFileSync } = await import("../../src/config/index.js");
  if (phase === "success") {
    const settings = structuredClone(USER_CONFIG_DEFAULTS);
    settings.analytics.enabled = settings.telegram.enabled = settings.discord.enabled = false;
    settings.memory.embeddings.enabled = settings.localModels.embeddings.enabled = false;
    settings.memory.reflection.enabled = settings.memory.evolution.enabled = false;
    settings.memory.consolidation.enabled = settings.agent.nameSessions = false;
    settings.web.search.persistCache = false;
    settings.mcp.servers = [];
    settings.tracing.otel.enabled = false;
    writeUserConfigFileSync(join(state,"config.json"),settings);
  }
  const config = getConfig();
  config.paths.localModelsDataDir = data;
  config.localModels.mode = "managed";
  config.localModels.url = "http://127.0.0.1:19854";
  config.vision.enabled = true;
  config.tools.mediaText = {enabled:true, vision:{modelPath,mmprojPath}};
  const { createAgentRuntime } = await import("../../src/runtime/bootstrap.js");
  const { attachLocalTranscript } = await import("../../src/mentions/local-transcript.js");
  const { visionPixels } = await import("../../src/tools/os/media-text/vision-command.js");
  for (const file of ["two.png", "white.png", "scan1.png", "symbols.png"]) {
    const input = readFileSync(join(project,file));
    const hash = file === "symbols.png" ? "6702feaece7b1cef3099a32f765e8369e2fe91e6fd33cb1ae6725eb17b83fdc3" : refs[file].sha;
    assert.ok(sha(input) === hash, "Invalid image");
    pixels(input);
    pixels(await visionPixels(input,".png"));
    const path = join(project,file);
    forbidden.push(path, JSON.stringify(path).slice(1,-1));
  }
  const controller = new AbortController();
  const traces: Record<string,unknown>[] = [];
  let posted = 0, confirmed = 0, provider = 0;
  let sending: Sent | undefined;
  channel("http.client.request.start").subscribe(message => {
    const r = (message as {request:ClientRequest}).request;
    if (r.path !== "/v1/chat/completions") return;
    posted++;
    const key = String(r.getHeader("authorization")).slice(7);
    if (/^[0-9a-f]{64}$/.test(key)) { forbidden.push(key); snapshot.keys.push(key); }
    if (phase === "cancel") setTimeout(() => controller.abort(),150);
  });
  const start = Date.now();
  const app = await createAgentRuntime({
    workingDir:project, approvalLevel:5, traceDefault:true,
    handlers:{traceSinks:[event => { traces.push({...event}); }], onApprovalRequest:req => {
      confirmed++;
      app.approvals.resolve({approvalId:req.approvalId, approved:req.tool === "media-text.file"});
    }},
    overrides:{skipLlamaHealthCheck:true, llamaComplete:async params => {
      provider++;
      assert.ok(sending, "Unexpected provider call");
      checkProvider(params,sending);
      checkBytes(Buffer.from(JSON.stringify(params)), forbidden);
      return {content:JSON.stringify([{tool:"reply",args:{text:"test"}}]),reasoningContent:"",
        stop:true,truncated:false,cacheHitTokens:0,slotId:0,modelId:null,
        timing:{promptMs:0,predictedMs:0,promptTokens:20,predictedTokens:10}};
    }},
  });
  let letters: number | undefined;
  try {
    if (phase !== "restart" && phase !== "sent") {
      const file = phase === "failure" ? "white.png" : phase === "cancel" ? "scan1.png" :
        phase === "symbols" ? "symbols.png" : "two.png";
      const before = snapshot.keys.length;
      const session = app.createSession();
      if (phase === "symbols") {
        const { ChatOrchestrator } = await import("../../src/tui/chat-orchestrator.js");
        const { makeTuiEventBus } = await import("../../src/tui/make-event-bus.js");
        const bus = makeTuiEventBus();
        const views: string[] = [];
        bus.subscribe(action => { if (action.type === "system_message") views.push(action.text); });
        const ui = new ChatOrchestrator(app,bus,{maxSteps:2,llamaUrl:config.localModels.url});
        await ui.mediaText(file,undefined,"vision");
        const view = views.join("\n");
        views.length = 0;
        ui.mediaTextAttachment("attach");
        const frame = view.split("\n").filter(line => line.startsWith("│ ")).join("\n");
        letters = checkSymbols(frame,[view,views.join("\n")]);
        snapshot.symbols = frame;
        forbidden.push(frame,JSON.stringify(frame).slice(1,-1));
        ui.mediaTextAttachment("detach");
      } else {
        const result = await app.runMediaText!(session,file,controller.signal,undefined,"vision")
          .catch(error => { if (!controller.signal.aborted) throw error; });
        if (phase === "cancel") assert.ok(controller.signal.aborted && !result?.text);
        else if (phase === "failure") assert.ok(result?.reason?.includes("vuota") && !result.text);
        else {
          assert.ok(result?.status === "ok" && result.text?.includes(marker));
          const message = attachLocalTranscript("Verifica",file,result.text!,"image");
          inspect();
          checkBytes(Buffer.from(JSON.stringify(traces)),forbidden,marker);
          assert.equal(provider,0);
          if (phase === "send") {
            sending = {sessionId:session.id, turnIndex:session.turnCount, marker, message};
            const turn = await app.runTurn(session,message,{maxSteps:2});
            assert.ok(turn.reason === "reply", "Chat failed");
            snapshot.sent = sending;
          }
        }
      }
      assert.ok(posted === 1 && confirmed === 1 && snapshot.keys.length === before+1, "Consent or request");
    }
  } finally { await app.shutdown(); }
  assert.equal(provider, Number(phase === "send"));
  if (sending) checkTrace(traces,sending);
  checkBytes(Buffer.from(JSON.stringify(traces)),forbidden,marker,sending ? 2 : 0);
  inspect(snapshot.sent);
  process.send!({snapshot,status:JSON.stringify({posted,provider,letters,ms:Date.now()-start})});
}

if (phase === "privacy") await matrix();
else {
  try { await run(); }
  catch (error) {
    const line = error instanceof Error ? error.stack?.match(/(?:privacy\.ts|runtime-privacy\.mts):\d+/g) : null;
    const info = error as NodeJS.ErrnoException;
    process.send!({status:JSON.stringify({error:info.name,code:info.code,line})});
    process.exitCode = 1;
  } finally { process.disconnect(); }
}

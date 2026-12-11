// Own synthetic app only. Requires Linux, a native Chromium executable and Bubblewrap namespaces.
import assert from "node:assert/strict";
import { createServer, get } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate } from "../../src/approval/approval-gate.js";
import { approvalRequestPayload } from "../../src/sidecar/approval-payload.js";
import { maskSecrets, knownSecretsFromEnv } from "../../src/error-reporting/secret-detector.js";
import { createAppReader } from "../../src/tools/app/app-reader.js";
import { createAppWriter } from "../../src/tools/app/app-writer.js";
import { createAppUiOpener } from "../../src/tools/app/app-tools.js";
assert.equal(process.platform, "linux");
const root = await mkdtemp(join(tmpdir(), "night15 app UI città "));
let tcp = 0, http = 0;
const spy = createServer((_req, res) => { http++; res.end("inert spy"); }); spy.on("connection", () => { tcp++; });
spy.listen(0, "127.0.0.1"); await once(spy, "listening");
const url = `http://127.0.0.1:${spy.address().port}/`;
await new Promise((resolve, reject) => get(url, response => { response.resume(); response.on("end", resolve); }).on("error", reject));
assert.equal(http, 1); assert(tcp >= 1); tcp = 0; http = 0;
const secret = "InertNight15NativeAppCredential6r"; process.env.OPENAI_API_KEY = secret;
const requests = [], payloads = [];
const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: true, grant: "category" }); } });
const approval = { approvals: gate, approvalRequired: true };
const ctx = { sessionId: "fixture", workingDir: root, stepIndex: 0, signal: new AbortController().signal };
const common = { stateDir: () => root, memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null };
try {
  const reader = createAppReader({ ...common, maskOutput: value => maskSecrets(value, knownSecretsFromEnv()) }), writer = createAppWriter({ ...common, approval });
  const html = `<style>body{font:30px sans-serif;background:#f0f8ff;padding:40px}</style><h1>Ordinary city</h1><p>Rome</p><p>${secret}</p><script>void fetch(${JSON.stringify(url)}).catch(()=>{});const i=new Image();i.src=${JSON.stringify(url)};</script>`;
  await writer.create("ordinary", "Ordinary city", html, ctx); requests.length = 0; payloads.length = 0;
  const result = await createAppUiOpener({ enabled: () => true, reader, writer, approval, executablePath: () => process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? "/usr/lib/chromium/chromium" })("ordinary", ctx);
  const jpeg = Buffer.from(result.base64, "base64"); assert.equal(result.mimeType, "image/jpeg"); assert(jpeg.length > 1000 && jpeg.length <= 524288); assert.equal(jpeg[0], 255); assert.equal(jpeg[1], 216);
  assert.equal(requests.length, 1); assert.equal(requests[0].category, "trust_config"); assert.equal(requests[0].oneShot, true);
  assert(!JSON.stringify({ requests, payloads, result, gate }).includes(secret));
  await new Promise(resolve => setTimeout(resolve, 300)); assert.equal(tcp, 0); assert.equal(http, 0);
  assert.deepEqual((await readdir(join(root, "apps/ordinary"))).sort(), ["app.json", "index.html"]);
  if (process.env.ATOMIC_AGENT_TEST_PREVIEW_OUTPUT) await writeFile(process.env.ATOMIC_AGENT_TEST_PREVIEW_OUTPUT, jpeg);
  console.log(JSON.stringify({ type: "executed", renderer: "native Linux Chromium/Bubblewrap", approval: "simulated explicit human decision", previewBytes: jpeg.length, tcp, http, spyControlHttp: 1, passed: 1, durablePreviews: 0 }));
} finally {
  spy.closeAllConnections(); spy.close(); await once(spy, "close"); await rm(root, { recursive: true, force: true });
}

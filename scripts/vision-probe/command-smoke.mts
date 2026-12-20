/** Standalone GPU smoke. Use a disposable state and the verified night 48 corpus. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ClientRequest } from "node:http";
import type { ApprovalRequest } from "../../src/approval/approval-gate.js";

if (process.env.ATOMIC_AGENT_VISION_E2E !== "1") throw Error("Set ATOMIC_AGENT_VISION_E2E=1");
function directory(name: string) {
  const value = process.env[name];
  if (!value || !isAbsolute(value)) throw Error("Missing test directory " + name);
  return value;
}
directory("ATOMIC_AGENT_STATE_DIR");
const project = directory("V_CORPUS");
const weights = directory("V_MODELS");
const data = directory("V_DATA");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const manifest = readFileSync(join(project, "refs.json"));
assert.equal(sha(manifest), "beedbbb2587dd81e06f795d899b74f9ee423487ad59e38a9701b1b77654fa8bf");
const refs = JSON.parse(manifest.toString());
const { getConfig } = await import("../../src/config/index.js");
const { ApprovalGate } = await import("../../src/approval/approval-gate.js");
const { createRuntimeMediaTextConsumer } = await import("../../src/runtime/composition/runtime-tool-catalog.js");
const { dispatchSlashCommand } = await import("../../src/tui/commands/slash-command-handler.js");
const config = getConfig();
config.paths.localModelsDataDir = data;
config.localModels.mode = "managed";
config.localModels.url = "http://127.0.0.1:19854";
config.vision.enabled = true;
config.tools.mediaText = { enabled: true, vision: {
  modelPath: join(weights, "Qwen3VL-4B-Instruct-Q4_K_M.gguf"),
  mmprojPath: join(weights, "mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf"),
} };
let confirmations = 0;
const gate = new ApprovalGate({ emit(req: ApprovalRequest) {
  assert.equal(req.tool, "media-text.file");
  confirmations++;
  gate.resolve({ approvalId: req.approvalId, approved: true });
} });
const consumer = createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []);
const normalize = (s: string) => s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";

async function trial(id: string, round: number) {
  const file = (id === "abort" ? "scan1" : id === "limits" ? "p01" : id) + ".png";
  assert.equal(sha(readFileSync(join(project, file))), refs[file].sha);
  const request = dispatchSlashCommand("/media-text --engine vision " + file);
  assert.equal(request.mediaTextEngine, "vision");
  assert.equal(request.mediaTextPath, file);
  const controller = new AbortController();
  const events = channel("http.client.request.start");
  let posted = false;
  function observe(message: unknown) {
    if ((message as { request: ClientRequest }).request.path !== "/v1/chat/completions") return;
    posted = true;
    if (id === "abort") setTimeout(() => controller.abort(), 500);
  }
  events.subscribe(observe);
  const before = confirmations;
  const start = Date.now();
  let result;
  try {
    result = await consumer.execute(file, {
      sessionId: "smoke", workingDir: project, stepIndex: 0, signal: controller.signal,
    }, undefined, request.mediaTextEngine);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally { events.unsubscribe(observe); }
  assert.equal(confirmations - before, 1);
  if (id === "limits") assert.ok(result?.reason?.includes("GPU") && !posted);
  else if (id === "abort") assert.ok(posted && controller.signal.aborted && !result?.text);
  else if (id === "white") assert.ok(posted && result?.reason?.includes("vuota") && !result.text);
  else {
    assert.ok(posted && result?.status === "ok" && result.text);
    const lines = result.text.split("\n").filter(line => line.startsWith("│")).join(" ");
    assert.ok(normalize(lines) === normalize(refs[file].ref));
  }
  console.log(JSON.stringify({ round, id, posted, ms: Date.now() - start }));
}

const ids = process.argv[2] === "limits" ? ["limits"] : ["p01", "two", "white", "abort"];
for (let round = 1; round <= 5; round++) for (const id of ids) await trial(id, round);

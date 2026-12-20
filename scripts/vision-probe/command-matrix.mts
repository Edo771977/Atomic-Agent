/** Opt-in command matrix. Use a disposable state and the verified night 48 corpus. */
import { checkBytes, isShortReview } from "./privacy.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ClientRequest } from "node:http";
import type { ApprovalRequest } from "../../src/approval/approval-gate.js";

if (process.env.ATOMIC_AGENT_VISION_E2E !== "1") throw Error("Set ATOMIC_AGENT_VISION_E2E=1");
if (process.argv[2] === "privacy") {
  await import("./runtime-privacy.mjs");
  process.exit(0);
}
function directory(name: string) {
  const value = process.env[name];
  if (!value || !isAbsolute(value)) throw Error("Missing test directory " + name);
  return value;
}
const state = directory("ATOMIC_AGENT_STATE_DIR");
const scratch = directory("V_PRIVATE_TEMP");
assert.equal(scratch, process.env.TMPDIR ?? process.env.TEMP);
const needles = new Set(["Transcribe only the visible text", "Officina Entrata nord", "Corpo di Polizia"]);
function inspect(root: string) {
  for (const entry of readdirSync(root, {withFileTypes:true})) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) inspect(path);
    else if (entry.isFile()) {
      const bytes = readFileSync(path);
      checkBytes(bytes, needles);
    }
  }
}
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
for (const path of Object.values(config.tools.mediaText.vision!)) {
  needles.add(path);
  needles.add(JSON.stringify(path).slice(1,-1));
}
let confirmations = 0;
const gate = new ApprovalGate({ emit(req: ApprovalRequest) {
  assert.equal(req.tool, "media-text.file");
  confirmations++;
  gate.resolve({ approvalId: req.approvalId, approved: true });
} });
const consumer = createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []);
const normalize = (s: string) => s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";


function distance(a: string[], b: string[]) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, word] of a.entries()) {
    const next = [i + 1];
    for (const [j, other] of b.entries())
      next.push(Math.min(row[j]! + Number(word !== other), row[j + 1]! + 1, next[j]! + 1));
    row = next;
  }
  return row[b.length]!;
}

let rejected = 0;
const totals = {photo: [0,0], layout: [0,0], empty: [0,0], small: [0,0]};
async function trial(file: string, round: number) {
  const ref = refs[file];
  const input = readFileSync(join(project, file));
  assert.equal(sha(input), ref.sha);
  const base64 = input.toString("base64");
  for (const at of [128, 512, Math.floor(base64.length / 2)]) {
    const fragment = base64.slice(at, at + 64);
    if (fragment.length === 64) needles.add(fragment);
  }
  const request = dispatchSlashCommand('/media-text --engine vision "' + file + '"');
  assert.equal(request.mediaTextEngine, "vision");
  assert.equal(request.mediaTextPath, file);
  const controller = new AbortController();
  const events = channel("http.client.request.start");
  let posted = false;
  function observe(message: unknown) {
    const client = (message as { request: ClientRequest }).request;
    if (client.path !== "/v1/chat/completions") return;
    posted = true;
    const token = String(client.getHeader("authorization")).slice(7);
    if (/^[0-9a-f]{64}$/.test(token)) needles.add(token);
  }
  events.subscribe(observe);
  const before = confirmations;
  const start = Date.now();
  let result;
  try {
    result = await consumer.execute(file, {
      sessionId: "matrix", workingDir: project, stepIndex: 0, signal: controller.signal,
    }, undefined, request.mediaTextEngine);
  } finally { events.unsubscribe(observe); }
  assert.equal(confirmations - before, 1);
  const group = ref.group as keyof typeof totals;
  const lines = result.text?.split("\n").filter(line => line.startsWith("│")).join(" ") ?? "";
  const words = (s: string) => normalize(s).split(" ").filter(Boolean);
  const expected = words(ref.ref);
  const negative = group === "empty";
  const shortReview = isShortReview(file, result);
  const accepted = posted && (shortReview || (negative ? !result.text && result.reason?.includes("vuota") :
    result.status === "ok" && !!lines));
  const errors = negative ? Number(!accepted) : distance(expected, words(lines));
  const size = negative ? 1 : expected.length;
  totals[group]![0]! += errors;
  totals[group]![1]! += size;
  console.log(JSON.stringify({ round, file, group, posted, accepted, shortReview, errors, size,
    digits: !!result.reason?.includes("cifre"), ocrMissing: !!result.reason?.includes("non eseguito"),
    failure: accepted ? undefined : ["Identità","Tempo","vuota","Meno di tre","verificabile","indisponibile","Memoria","limite"].find(s => result.reason?.includes(s)), ms: Date.now() - start }));
  inspect(state);
  inspect(scratch);
  if (!accepted) rejected++;
}
for (const file of Object.keys(refs)) {
  for (let i = 1; i <= (refs[file].group === "empty" ? 3 : 1); i++) await trial(file, i);
}
console.log(JSON.stringify(totals));
assert.equal(rejected, 0, "Unexpected refusals or false positives");
assert.deepEqual(totals.empty, [0,24]);
assert.ok(totals.photo[0]! / totals.photo[1]! <= 0.044);
assert.ok(totals.layout[0]! / totals.layout[1]! <= 0.015);

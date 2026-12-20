/** Opt-in command matrix. Use a disposable state and the verified night 48 corpus. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { channel } from "node:diagnostics_channel";

import { isAbsolute, join } from "node:path";
import { execFileSync } from "node:child_process";
import type { ApprovalRequest } from "../../src/approval/approval-gate.js";

if (process.env.ATOMIC_AGENT_VISION_E2E !== "1") throw Error("Set ATOMIC_AGENT_VISION_E2E=1");
function directory(name: string) {
  const value = process.env[name];
  if (!value || !isAbsolute(value)) throw Error("Missing test directory " + name);
  return value;
}

const state = directory("ATOMIC_AGENT_STATE_DIR");
const project = directory("V_CORPUS");
const weights = directory("V_MODELS");
const data = directory("V_DATA");
let opens = 0, children = 0, requests = 0, prompts = 0;
const original = fs.open;
fs.open = async (path, ...args) => {
  if (String(path) === join(project, "two.png")) opens++;
  return original(path, ...args);
};
syncBuiltinESMExports();
channel("child_process.spawn").subscribe(() => children++);
channel("http.client.request.start").subscribe(() => requests++);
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

const pair = config.tools.mediaText.vision!;
const request = dispatchSlashCommand("/media-text --engine vision two.png");
assert.equal(request.mediaTextEngine, "vision");
assert.equal(request.mediaTextPath, "two.png");
const cases = {
  missing: "non configurata",
  binary: "Inserisci il server",
  deny: "Consenso non ottenuto",
  cancel: "annullata",
  extra: "file estranei",
  hash: "Identità non verificata",
  ...(process.platform === "linux" && {
    writable: "cartella non protetta: scrivibile",
    acl: "cartella non protetta.",
  }),
};
const folder = await fs.mkdtemp(join(state, "matrix "));
const bin = join(folder, "vision", "b13494");
await fs.mkdir(bin, {recursive:true});
await fs.writeFile(join(bin, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "");
await fs.writeFile(join(bin, "foreign"), "");
try {
  const installs: Record<string, typeof pair> = {};
  for (const id of ["hash", "writable", "acl"]) {
    if (!(id in cases)) continue;
    const dir = join(folder, id);
    await fs.mkdir(dir);
    const modelPath = join(dir, "bad.gguf");
    await fs.writeFile(modelPath, "invalid weights");
    installs[id] = {modelPath, mmprojPath:modelPath};
    if (id === "writable") await fs.chmod(dir, 0o777);
    if (id === "acl") {
      await fs.chmod(dir, 0o775);
      execFileSync("/usr/bin/setfacl", ["-m", "u:65534:rwx", dir]);
    }
  }
  for (let i = 0; i < 20; i++) for (const [id, message] of Object.entries(cases)) {
    const controller = new AbortController();
    const gate = new ApprovalGate({ emit(req: ApprovalRequest) {
      assert.equal(req.tool, "media-text.file");
      assert.equal(opens, 0);
      assert.equal(children, 0);
      prompts++;
      if (id === "cancel") controller.abort();
      else gate.resolve({ approvalId: req.approvalId, approved: id !== "deny" });
    } });
    config.paths.localModelsDataDir = id === "binary" ? join(folder, "absent") : id === "extra" ? folder : data;
    config.tools.mediaText.vision = id === "missing" ? undefined : installs[id] ?? pair;
    const consumer = createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []);
    opens = children = requests = prompts = 0;
    const start = performance.now();
    const result = await consumer.execute(request.mediaTextPath, {
      sessionId:"matrix", workingDir:project, stepIndex:0, signal:controller.signal,
    }, undefined, request.mediaTextEngine).catch(error => {
      if (id !== "cancel" || !controller.signal.aborted || error !== controller.signal.reason) throw error;
      return undefined;
    });
    if (id === "cancel") assert.equal(result, undefined);
    else assert.ok(result && !result.text && result.status === "ask-human" && result.reason?.includes(message), id);
    assert.equal(prompts, Number(id !== "missing" && id !== "binary"));
    assert.equal(opens, Number(id === "extra" || id in installs));
    assert.equal(children + requests, 0);
    console.log(JSON.stringify({id, i, opens, children, requests, ms:performance.now()-start}));
  }
} finally {
  fs.open = original;
  syncBuiltinESMExports();
  await fs.rm(folder, {recursive:true});
}

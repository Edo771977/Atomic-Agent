import { afterEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import * as config from "../config/index.js";
import { resolveChatModelWeightsPath } from "../local-llm/backend-paths.js";
import { catalogSamplingFileIdentity } from "../local-llm/catalog/gguf-sampling.js";
import { LOCAL_MODELS_CATALOG } from "../local-llm/catalog/models-catalog.js";
import { encodeSyntheticGguf } from "../local-llm/catalog/gguf-metadata.fixtures.js";
import { CORE_VERSION, coreSessionPath, coreVersionDir, writeCoreJson } from "../local-llm/core/core-state.js";
import { loadCoreSession } from "../local-llm/core/core-sessions.js";
import * as listenerProbes from "../local-llm/server/engine-pid-identity.js";
import type { PortHolder } from "../local-llm/server/port-holder.js";
import { LlamaServerClient } from "./llama-server-client.js";
import { resolveSamplingFields } from "./model-sampling-fields.js";

vi.mock("../local-llm/core/core-state.js", async original => ({
  ...await original<typeof import("../local-llm/core/core-state.js")>(),
  coreKeyForUrl: () => null,
}));

// Keep the Core protocol and completion transports entirely in memory.
const fakeCore = vi.hoisted(() => ({ call: vi.fn(), snapshot: vi.fn(), instanceId: "fixture" }));
vi.mock("../local-llm/core/core-client.js", () => ({
  withCoreClient: async (_root: string, _version: string, use: (client: typeof fakeCore) => Promise<unknown>) => use(fakeCore),
}));
vi.mock("../local-llm/core/core-process-identity.js", () => ({
  withCoreProcessIdentity: async (record: object) => ({ ...record, pidStartTimeMs: 42 }),
}));
vi.mock("../config/windows-acl.js", () => ({ restrictWindowsAcl: () => {} }));

const port = 9911;
const base = `http://127.0.0.1:${port}`;
const temp = realpathSync.native(tmpdir());
const roots: string[] = [];
const first = LOCAL_MODELS_CATALOG[0]!;
const second = LOCAL_MODELS_CATALOG[1]!;

function fixture(options: { sampling?: boolean; external?: boolean } = {}) {
  const root = mkdtempSync(join(temp, "w283-wire-"));
  const tail = relative(temp, realpathSync.native(root));
  if (!tail.startsWith("w283-wire-") || tail.includes(sep)) throw new Error("invalid temporary root");
  roots.push(root);
  const settings = structuredClone(config.getConfig());
  settings.paths.localModelsDataDir = root;
  settings.localModels.url = base;
  settings.localModels.mode = options.external ? "external" : "managed";
  settings.localModels.managed.port = port;
  settings.localModels.apiKey = "fixture-test-key";
  settings.localModels.modelSampling = options.sampling ?? true;
  vi.spyOn(config, "getConfig").mockReturnValue(settings);

  const firstPath = resolveChatModelWeightsPath(root, first);
  const secondPath = resolveChatModelWeightsPath(root, second);
  for (const [path, temperature] of [[firstPath, 0.8], [secondPath, 1.5]] as const) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, encodeSyntheticGguf({
      "general.sampling.temp": temperature,
      "general.sampling.top_p": 0.875,
      "general.sampling.top_k": 24,
      "general.sampling.min_p": 0.125,
      "general.sampling.penalty_repeat": 1.25,
      "general.sampling.penalty_last_n": 64,
    }));
  }
  const record = coreSessionPath(root, "chat");
  mkdirSync(dirname(record), { recursive: true });
  const putRecord = (modelId: string, modelPath: string, extra: Record<string, unknown> = {}) => writeFileSync(record, JSON.stringify({
    pid: 4321, port, model_id: modelId, model_path: modelPath, is_embedding: false,
    api_key: "fixture-test-key", coreVersion: CORE_VERSION, instanceId: "fixture",
    samplingLoadIdentity: catalogSamplingFileIdentity(root, { modelId, modelPath }), ...extra,
  }));
  putRecord(first.id, firstPath);
  const holder = vi.spyOn(listenerProbes, "findRegisteredEnginePortHolder").mockResolvedValue({
    pid: 4321, atagDataDir: root, coreManaged: true,
  } as PortHolder);
  vi.spyOn(listenerProbes, "readEngineIdentity").mockResolvedValue({});
  vi.spyOn(listenerProbes, "judgeEnginePid").mockResolvedValue({ signal: true });
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return response(body.stream === true);
  });
  const client = new LlamaServerClient({
    fetchImpl, progressWatch: false, ownEngineState: () => "running", completionRetries: 2, sleep: async () => {},
  });
  return { root, client, firstPath, secondPath, putRecord, holder, fetchImpl, bodies };
}

function response(stream: boolean): Response {
  return stream
    ? new Response('data: {"content":"x","stop":true}\n\n', { headers: { "content-type": "text/event-stream" } })
    : Response.json({ content: "x", stop: true });
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) {
    const tail = relative(temp, realpathSync.native(root));
    if (!tail.startsWith("w283-wire-") || tail.includes(sep)) throw new Error("refusing fixture cleanup");
    rmSync(root, { recursive: true, force: true });
  }
});

it.each([false, true])("applies managed recommendations only under explicit request settings (streaming=%s)", async stream => {
  const f = fixture();
  const request = { prompt: "original prompt", grammar: "original grammar", temperature: 0, topK: 11, repeatLastN: 12, localSamplingModelId: first.id };
  if (stream) {
    for await (const _ of f.client.completeStream(request)) { /* Drain the synthetic response. */ }
  } else {
    await f.client.complete(request);
  }
  expect(f.bodies).toHaveLength(1);
  expect(f.bodies[0]).toMatchObject({
    prompt: "original prompt", grammar: "original grammar", stream,
    temperature: 0, top_k: 11, top_p: 0.875, min_p: 0.125, repeat_penalty: 1.25, repeat_last_n: 12,
  });
  expect(f.bodies[0]).not.toHaveProperty("localSamplingModelId");
});

it("keeps explicit environment overrides under the request and over model defaults", () => {
  expect(resolveSamplingFields({ topK: 0 }, { temperature: 0.4, topK: 99 }, { temperature: 0.8, topK: 24, minP: 0.125 }))
    .toMatchObject({ temperature: 0.4, top_k: 0, min_p: 0.125 });
});

it.each(["off", "external", "wrong-path", "unverified", "wrong-pin", "embedding"] as const)("keeps the original wire defaults for %s", async kind => {
  const f = fixture({ sampling: kind !== "off", external: kind === "external" });
  if (kind === "wrong-path") f.putRecord(first.id, f.secondPath);
  if (kind === "unverified") f.holder.mockResolvedValue(null);
  if (kind === "embedding") f.putRecord(first.id, f.firstPath, { is_embedding: true });
  await f.client.complete({ prompt: "untouched", localSamplingModelId: kind === "wrong-pin" ? second.id : first.id });
  expect(f.bodies[0]).toMatchObject({ prompt: "untouched", temperature: 0.2, top_p: 0.95, top_k: 40, repeat_penalty: 1.1, repeat_last_n: 256 });
  expect(f.bodies[0]).not.toHaveProperty("min_p");
});

it.each([false, true])("drops previously applied values on retry after the pinned model changes (streaming=%s)", async stream => {
  const f = fixture();
  f.fetchImpl.mockImplementationOnce(async (_url, init) => {
    f.bodies.push(JSON.parse(String(init?.body)));
    f.putRecord(second.id, f.secondPath);
    return new Response("temporary error", { status: 503 });
  });
  const request = { prompt: "original", localSamplingModelId: first.id };
  if (stream) {
    for await (const _ of f.client.completeStream(request)) { /* Drain the synthetic response. */ }
  } else {
    await f.client.complete(request);
  }
  expect(f.bodies).toHaveLength(2);
  expect(f.bodies[0]).toMatchObject({ temperature: 0.8, min_p: 0.125 });
  expect(f.bodies[1]).toMatchObject({ temperature: 0.2 });
  expect(f.bodies[1]).not.toHaveProperty("min_p");
});


it.each([false, true])("uses only the file identity recorded at a fresh Core load (streaming=%s)", async stream => {
  const f = fixture();
  const binary = join(f.root, "fake-core");
  writeFileSync(binary, "fixture only");
  writeCoreJson(join(coreVersionDir(f.root, CORE_VERSION), "backend.json"), {
    coreVersion: CORE_VERSION, provider: "llamacpp", binary,
  });
  const session = {
    pid: 4321, port, model_id: first.id, model_path: f.firstPath, is_embedding: false,
    api_key: "fixture-test-key", provider: "llamacpp", generation: "initial",
  };
  const load = () => loadCoreSession(f.root, { role: "chat", modelId: first.id, modelPath: f.firstPath, port, args: [] });
  const send = async () => {
    const request = { prompt: "same prompt", topK: 11, localSamplingModelId: first.id };
    if (stream) {
      for await (const _ of f.client.completeStream(request)) { /* Drain the synthetic response. */ }
    } else await f.client.complete(request);
    return f.bodies.at(-1)!;
  };
  const expectBaseline = async () => {
    const body = await send();
    expect(body).toMatchObject({ temperature: 0.2, top_k: 11 });
    expect(body).not.toHaveProperty("min_p");
  };
  f.putRecord(first.id, f.firstPath, { samplingLoadIdentity: undefined });
  await expectBaseline(); // An older host record has no load-time witness.
  fakeCore.snapshot.mockResolvedValue({ sessions: [] });
  fakeCore.call.mockResolvedValue({ session, created: true });
  await load();
  expect(await send()).toMatchObject({ temperature: 0.8, min_p: 0.125, top_k: 11 });

  fakeCore.snapshot.mockResolvedValue({ sessions: [session] });
  fakeCore.call.mockResolvedValue({ session, created: false });
  await load();
  expect(await send()).toMatchObject({ temperature: 0.8, min_p: 0.125 });
  const replaceWeights = (temperature: number) => {
    const replacement = join(f.root, "replacement.gguf");
    writeFileSync(replacement, encodeSyntheticGguf({ "general.sampling.temp": temperature, "general.sampling.min_p": 0.25 }));
    renameSync(replacement, f.firstPath);
  };
  replaceWeights(1.5);
  await expectBaseline(); // Same path, different weights while the original engine stays live.
  fakeCore.snapshot.mockResolvedValue({ sessions: [session] });
  fakeCore.call.mockResolvedValue({ session, created: false });
  await load();
  await expectBaseline(); // Core reused the resident engine, so no new file can be attested.

  fakeCore.snapshot.mockResolvedValue({ sessions: [] });
  fakeCore.call.mockImplementationOnce(async () => {
    replaceWeights(1.5);
    return { session: { ...session, generation: "changed-during-load" }, created: true };
  });
  await load();
  await expectBaseline();

  fakeCore.call.mockResolvedValue({ session: { ...session, generation: "reloaded" }, created: true });
  await load();
  expect(await send()).toMatchObject({ temperature: 1.5, min_p: 0.25, top_k: 11 });
});

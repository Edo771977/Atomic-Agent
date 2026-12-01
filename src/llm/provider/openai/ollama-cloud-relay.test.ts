import { afterEach, expect, it, vi } from "vitest";
import { setOfflineNetwork } from "../../offline-network.js";
import { makeProviderPolicy, runWithProviderPolicy } from "../../provider-policy.js";
import { setPrivacyShieldEnabled } from "../../../privacy/index.js";
import { OpenAiProvider } from "./openai-provider.js";

const cloud = "gpt-oss:120b-cloud";
const prompt = "Contact ana@example.test";
const request = { prompt, maxTokens: 32 };
const image = { prompt, images: [{ id: 1, bytes: Uint8Array.of(1), mimeType: "image/png" }] };
const audio = { prompt, audio: { bytes: Uint8Array.of(1), format: "wav" as const } };

function fixture(model = cloud, url = "http://localhost:11434", id = "test-daemon") {
  const bodies: string[] = [];
  const fetchImpl = vi.fn(async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    bodies.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
  });
  const provider = new OpenAiProvider({ id, baseUrl: url, defaultChatModel: model, apiKey: "", fetchImpl, supportsVision: true, supportsAudio: true });
  return { provider, bodies };
}

afterEach(() => { setOfflineNetwork(false); setPrivacyShieldEnabled(false); });

it.each(["complete", "stream", "image", "audio"] as const)("refuses offline Ollama Cloud before %s goes to the daemon", async method => {
  const { provider, bodies } = fixture("qwen:cloud");
  setOfflineNetwork(true);
  const call = () => {
    switch (method) {
      case "complete": return provider.complete(request);
      case "stream": return provider.completeStream(request).next();
      case "image": return provider.describeImage(image);
      case "audio": return provider.describeAudio(audio);
    }
  };
  await expect(call()).rejects.toMatchObject({ code: "ATOMIC_AGENT_OFFLINE" });
  expect(bodies).toEqual([]);
});

it("uses the actual image pin in both directions", async () => {
  setOfflineNetwork(true);
  const local = fixture("qwen:7b");
  await expect(local.provider.describeImage({ ...image, model: cloud })).rejects.toMatchObject({ code: "ATOMIC_AGENT_OFFLINE" });
  expect(local.bodies).toEqual([]);
  const remote = fixture();
  await remote.provider.describeImage({ ...image, model: "qwen:7b" });
  expect(remote.bodies).toHaveLength(1);
});

it("masks text and refuses opaque media on a cloud relay under Shield", async () => {
  const { provider, bodies } = fixture();
  setPrivacyShieldEnabled(true);
  await provider.complete(request);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).not.toContain("ana@example.test");
  await expect(provider.describeImage(image)).rejects.toThrow(/Privacy Shield/i);
  await expect(provider.describeAudio(audio)).rejects.toThrow(/Privacy Shield/i);
  expect(bodies).toHaveLength(1);
});

it("requires the cloud host in a constrained project as well as the daemon", async () => {
  const { provider, bodies } = fixture();
  const policy = { key: "/project", matchedDir: "/project", allowedProviders: [provider.id] };
  await expect(runWithProviderPolicy(makeProviderPolicy(policy), () => provider.complete(request))).rejects.toMatchObject({ reason: "remote-endpoint", endpointHost: "ollama.com" });
  expect(bodies).toEqual([]);
  await runWithProviderPolicy(makeProviderPolicy({ ...policy, allowedProviderHosts: ["ollama.com"] }), () => provider.complete(request));
  expect(bodies).toHaveLength(1);
});

it("retains the wire for local models and other compatible providers", async () => {
  const scenarios = [["qwen:7b", "http://localhost:11434"], [cloud, "http://localhost:8080"]] as const;
  for (const [model, url] of scenarios) {
    const { provider, bodies } = fixture(model, url);
    await provider.complete(request);
    setOfflineNetwork(true); setPrivacyShieldEnabled(true);
    await provider.complete(request);
    expect(bodies[1]).toBe(bodies[0]);
    setOfflineNetwork(false); setPrivacyShieldEnabled(false);
  }
});

it("honors an explicit local model and permits a legacy-local deduction", async () => {
  const { provider, bodies } = fixture();
  const mode = { mode: "local" as const, modelId: cloud, providerId: provider.id };
  await expect(provider.complete({ ...request, modelMode: { ...mode, source: "provider" } })).rejects.toThrow(/local-only/i);
  await provider.complete({ ...request, modelMode: { ...mode, source: "legacy" } });
  expect(bodies).toHaveLength(1);
});

it("rechecks the cloud hop before the physical send and its budget reservation", async () => {
  const { provider, bodies } = fixture();
  const reserve = vi.fn();
  await expect(provider.complete({ ...request, beforeSend: () => setOfflineNetwork(true),
    requestBudget: { beforeSend: reserve, onResponse: vi.fn() },
  })).rejects.toMatchObject({ code: "ATOMIC_AGENT_OFFLINE" });
  expect(bodies).toEqual([]);
  expect(reserve).not.toHaveBeenCalled();
});

it("masks a streamed prompt on the same cloud route", async () => {
  const { provider, bodies } = fixture();
  setPrivacyShieldEnabled(true);
  await provider.completeStream(request).next();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).not.toContain("ana@example.test");
});

it("permits explicitly unshielded media when the cloud destination is allowed", async () => {
  const fetchImpl = vi.fn(async () => Response.json({ choices: [{ message: { content: "ok" } }] }));
  const provider = new OpenAiProvider({ baseUrl: "http://localhost:11434", id: "ollama", defaultChatModel: cloud,
    apiKey: "", supportsAudio: true, supportsVision: true, privacy: { shield: "off" }, fetchImpl });
  setPrivacyShieldEnabled(true);
  await provider.describeImage(image);
  await provider.describeAudio(audio);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("requires both the named provider and the private daemon host under constraints", async () => {
  const { provider, bodies } = fixture(cloud, "http://192.168.9.9:11434");
  for (const [ids, hosts] of [
    [["other"], ["192.168.9.9", "ollama.com"]],
    [[provider.id], ["ollama.com"]],
  ] as const) {
    const policy = makeProviderPolicy({ key: "/project", matchedDir: "/project", allowedProviders: [...ids], allowedProviderHosts: [...hosts] });
    await expect(runWithProviderPolicy(policy, () => provider.complete(request))).rejects.toMatchObject({ code: "ATOMIC_AGENT_PROVIDER_NOT_ALLOWED" });
  }
  expect(bodies).toEqual([]);
});

it.each(["https://gateway.example:11434", "https://notollama.com:11434"])(
  "recognizes a remote daemon when judging both cloud destinations at %s", async url => {
    const { provider, bodies } = fixture(cloud, url, "lab");
    const policy = makeProviderPolicy({ key: "/project", matchedDir: "/project", allowedProviders: ["lab"] });
    await expect(runWithProviderPolicy(policy, () => provider.complete(request))).rejects.toMatchObject({
      reason: "remote-endpoint", endpointHost: "ollama.com",
    });
    expect(bodies).toEqual([]);
  },
);

it("classifies the daemon once for context windows and cloud admission", async () => {
  const { isOllamaDaemon } = await import("../ollama/model-destination.js");
  const { isOllamaEntry } = await import("../ollama/ollama-context-window.js");
  for (const [url, expected] of [
    ["https://ollama.com:11434", false], ["https://api.ollama.com:11434", false],
    ["https://notollama.com:11434", true], ["https://gateway.example:11434", true],
    ["https://gateway.example:8443", false], ["invalid", false],
  ] as const) {
    expect(isOllamaDaemon("lab", url), url).toBe(expected);
    expect(isOllamaEntry({ id: "lab", baseUrl: url }), url).toBe(expected);
  }
});

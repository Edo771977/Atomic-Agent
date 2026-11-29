import { afterEach, describe, expect, it, vi } from "vitest";
import { perTurnModelRefusal } from "./per-turn-model.js";
import { fetchOpenAiCompatModels } from "../llm/provider/openai/fetch-openai-compat-models.js";
import { OPENROUTER_MODELS_CATALOG } from "../llm/provider/openrouter/openrouter-models-catalog.js";
import type { ResolvedLlmConfig } from "../llm/provider/registry/provider-types.js";
import { parseLlmRunModeConfig } from "../config/llm-run-mode-config.js";

/**
 * ATO-1148 adaptation: a per-turn model is a model the entry is known to
 * serve, not any string a client sends (an unbounded id would build one
 * provider copy per string and price it at nothing).
 */
const resolved = {
  activeTextProvider: "compat",
  activeEmbeddingProvider: "compat",
  toolTransport: "auto",
  providers: [
    {
      id: "compat",
      kind: "openai-compatible",
      baseUrl: "https://compat.example.invalid",
      defaultChatModel: "base-model",
      userModels: [{ id: "hand-priced", pricing: { input: 1, output: 2 } }],
    },
    { id: "router", kind: "openrouter", baseUrl: "https://openrouter.ai/api/v1", defaultChatModel: "openrouter/auto" },
    { id: "deepseek", kind: "openai-compatible", baseUrl: "https://api.deepseek.com", defaultChatModel: "deepseek-chat" },
    { id: "listed", kind: "openai-compatible", baseUrl: "https://listed.example.invalid", defaultChatModel: "a" },
  ],
} as unknown as ResolvedLlmConfig;

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["openrouter", "https://openrouter.ai/api/v1", "Qwen 2.5 72B"],
  ["compat", "http://127.0.0.1:4891/v1", "My Local Model"],
])("runs the configured Fusion model with internal spaces on %s", (id, baseUrl, model) => {
  const providers: ResolvedLlmConfig["providers"] = [{ id, kind: "openai-compatible", baseUrl, defaultChatModel: "base-model" }];
  const runMode = parseLlmRunModeConfig({ mode: "fusion", fusion: { team: {
    directors: [`${id}:base-model`], workers: [`${id}:${model}`],
  } } }, providers, "llm.runMode");
  expect(runMode.fusion?.team?.workers).toEqual([`${id}:${model}`]);
  expect(perTurnModelRefusal({ ...resolved, providers, runMode }, id, model, { fusionWorker: true })).toBeNull();
});

describe("perTurnModelRefusal: the model must be known for the entry", () => {
  it("refuses a model no source knows for the entry, naming it", () => {
    const refusal = perTurnModelRefusal(resolved, "compat", "made-up-model");
    expect(refusal).toMatch(/made-up-model/);
    expect(refusal).toMatch(/compat/);
  });

  it("takes the entry's own model and its userModels", () => {
    expect(perTurnModelRefusal(resolved, "compat", "base-model")).toBeNull();
    expect(perTurnModelRefusal(resolved, "compat", "hand-priced")).toBeNull();
  });

  it("takes a model of the bundled catalog and of the models.dev snapshot for its preset", () => {
    const catalogModel = [...OPENROUTER_MODELS_CATALOG.keys()].find((id) => id !== "openrouter/auto")!;
    expect(perTurnModelRefusal(resolved, "router", catalogModel)).toBeNull();
    expect(perTurnModelRefusal(resolved, "deepseek", "deepseek-v4-pro")).toBeNull();
    expect(perTurnModelRefusal(resolved, "deepseek", "deepseek-made-up")).not.toBeNull();
  });

  it("takes a model in the entry's cached /v1/models list", async () => {
    expect(perTurnModelRefusal(resolved, "listed", "from-the-list")).not.toBeNull();
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ data: [{ id: "from-the-list" }] }), { status: 200 }));
    await fetchOpenAiCompatModels("https://listed.example.invalid");
    expect(perTurnModelRefusal(resolved, "listed", "from-the-list")).toBeNull();
  });
});

describe("perTurnModelRefusal: a fusion team member's model is known for its provider (issue #37)", () => {
  const withTeam = (team: unknown): ResolvedLlmConfig => ({
    ...resolved,
    providers: [...resolved.providers, { id: "codex", kind: "subscription-cli", subscriptionCli: { cli: "codex" } }],
    ...(team === undefined ? {} : { runMode: { fusion: { team } } }),
  }) as unknown as ResolvedLlmConfig;

  it("refuses a subscription CLI's model no source knows", () => {
    expect(perTurnModelRefusal(withTeam(undefined), "codex", "model-team")).not.toBeNull();
  });

  it.each(["directors", "workers", "reviewers"])("takes a model the team lists for that provider among its %s", (role) => {
    const team = { directors: ["compat:base-model"], [role]: ["codex:model-team"] };
    expect(perTurnModelRefusal(withTeam(team), "codex", "model-team", { fusionWorker: true })).toBeNull();
  });

  it("a member on another provider does not make the model known here", () => {
    const team = { directors: ["compat:model-team"] };
    expect(perTurnModelRefusal(withTeam(team), "codex", "model-team")).not.toBeNull();
  });
});

describe("Codex team models remain distinct from client turn overrides", () => {
  const configured = (model?: string): ResolvedLlmConfig => ({
    ...resolved,
    providers: [...resolved.providers, { id: "codex", kind: "subscription-cli", subscriptionCli: { cli: "codex" }, ...(model === undefined ? {} : { defaultChatModel: model }) }],
    runMode: { mode: "fusion", fusion: { team: { directors: ["compat:base-model"], workers: ["codex:default"], reviewers: ["codex:gpt-5-codex"] } } },
  }) as unknown as ResolvedLlmConfig;
  it.each([undefined, ""])("accepts codex:default with entry model %s for a Fusion leg", model => {
    expect(perTurnModelRefusal(configured(model), "codex", "default", { fusionWorker: true })).toBeNull();
    expect(perTurnModelRefusal(configured(model), "codex", "", { fusionWorker: true })).toBeNull();
  });
  it("accepts the configured team reviewer model", () => {
    expect(perTurnModelRefusal(configured(), "codex", "gpt-5-codex", { fusionWorker: true })).toBeNull();
  });
  it.each([false, true])("refuses padded Codex configured model ids (fusionWorker=%s)", fusionWorker => {
    for (const entryModel of ["base", " base "]) {
      for (const model of [" base", "base ", " base "]) {
        expect(perTurnModelRefusal(configured(entryModel), "codex", model, { fusionWorker })).not.toBeNull();
      }
    }
    expect(perTurnModelRefusal(configured("base"), "codex", "base", { fusionWorker })).toBeNull();
  });
  it.each([" ", "  ", " default "])("refuses a padded Codex Fusion sentinel %j", model => {
    expect(perTurnModelRefusal(configured("default"), "codex", model, { fusionWorker: true })).not.toBeNull();
  });
  it.each(["", "default"])("refuses client Codex sentinel %j even when a team is configured", model => {
    expect(perTurnModelRefusal(configured(), "codex", model)).not.toBeNull();
    expect(perTurnModelRefusal(configured(), "codex", model, { fusionWorker: false })).not.toBeNull();
  });
  it("still refuses an arbitrary client turn model even if the team knows it", () => {
    expect(perTurnModelRefusal(configured(), "codex", "gpt-5-codex")).toMatch(/Codex CLI/);
    expect(perTurnModelRefusal(configured(), "codex", "other", { fusionWorker: true })).toMatch(/Codex CLI/);
  });
});

it("allows a configured local OpenAI-compatible model for Fusion workers only", () => {
  const local = {
    ...resolved,
    providers: [...resolved.providers,
      { id: "studio", kind: "openai-compatible", baseUrl: "http://127.0.0.1:1234/v1", defaultChatModel: "base" } as const,
      { id: "llama", kind: "llama-server", url: "http://127.0.0.1:8000" } as const,
    ],
    runMode: { mode: "fusion", fusion: { workerProvider: "studio", workerModel: "worker-model" } } as const,
  };
  expect(perTurnModelRefusal(local, "studio", "worker-model")).toMatch(/cloud providers only/);
  expect(perTurnModelRefusal(local, "studio", "worker-model", { fusionWorker: true })).toBeNull();
  expect(perTurnModelRefusal(local, "studio", "unknown", { fusionWorker: true })).toMatch(/not known/);
  expect(perTurnModelRefusal(local, "llama", "worker-model", { fusionWorker: true })).toMatch(/cloud providers only/);
});

it("validates a Fusion worker pin using its parent session's director", () => {
  const config: ResolvedLlmConfig = {
    ...resolved, activeTextProvider: "router",
    providers: [...resolved.providers, {
      id: "studio", kind: "openai-compatible", baseUrl: "http://127.0.0.1:1234/v1", defaultChatModel: "base",
    }],
    runMode: { mode: "fusion", fusion: {
      orchestratorProvider: "compat", workerProvider: "studio", workerModel: "session-worker",
    } },
  };
  const teamChoice = { director: { providerId: "compat", model: "base-model", ref: "compat:base-model" } };
  expect(perTurnModelRefusal(config, "studio", "session-worker", { fusionWorker: true })).toMatch(/not known/);
  expect(perTurnModelRefusal(config, "studio", "session-worker", { fusionWorker: true, teamChoice })).toBeNull();
  expect(perTurnModelRefusal(config, "studio", "other-unknown", { fusionWorker: true, teamChoice })).toMatch(/not known/);
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { getConfig, type AtomicAgentConfig } from "../config/index.js";
import { makeProviderPolicy, runWithProviderPolicy } from "../llm/provider-policy.js";
import type { CompletionRequest, CompletionResult } from "../llm/provider/completion-types.js";
import { fakeProvider } from "../llm/provider/fake-provider.fixture.js";
import type { LlmProvider } from "../llm/provider/llm-provider.js";

import type { BuiltSpecs } from "./models-bench-providers.js";
import { runModelsCouncil } from "./models-council-command.js";

const BASE_URL = "https://council-member.invalid";
const JUDGE_URL = "https://council-judge.invalid";
const SECRET = "a-literal-private-config-key-24682468";
function config(): AtomicAgentConfig {
  const value = structuredClone(getConfig());
  const model = (id: string) => ({
    id, kind: "chat" as const, contextWindow: 16_000,
    pricing: { input: 10, output: 100 },
  });
  return {
    ...value,
    llm: {
      activeTextProvider: "or", activeEmbeddingProvider: "or", toolTransport: "auto",
      providers: [
        { id: "or", kind: "openai-compatible", baseUrl: BASE_URL, apiKey: SECRET, userModels: [model("a"), model("b")] },
        { id: "judge", kind: "openai-compatible", baseUrl: JUDGE_URL, userModels: [model("j")] },
      ],
    },
  };
}

const consent = ["--consent", "--budget-usd", "1.5"];
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const JUDGE_REPLY = [
  "## Agree",
  "- SQL is fine",
  "## Disagree",
  "- A says Postgres, B says SQLite",
  "## Unique",
  "### Answer A",
  "- replication",
  "### Answer B",
  "- none",
].join("\n");

function result(content: string): CompletionResult {
  return {
    content,
    reasoningContent: "",
    stop: true,
    truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 0, predictedTokens: 0 },
    cacheHitTokens: 0,
    slotId: -1,
    modelId: null,
    usage: { promptTokens: 10, completionTokens: 3, totalTokens: 13 },
  };
}

const isJudgePrompt = (r: CompletionRequest) => String(r.prompt).includes("judge of a model council");

/** A model that answers `answer` and, when asked to judge, `judgeReply`. */
function model(answer: string, seen: CompletionRequest[], judgeReply: string | Error = JUDGE_REPLY): LlmProvider {
  return fakeProvider("unused", "native_tools", async (request) => {
    seen.push(request);
    if (isJudgePrompt(request)) {
      if (judgeReply instanceof Error) throw judgeReply;
      return result(judgeReply);
    }
    if (String(request.prompt).includes("reviewer on a model council")) {
      return result("FINAL RANKING:\n1. Answer A\n2. Answer B");
    }
    return result(answer);
  });
}

function harness(providers: Record<string, LlmProvider>, refused: BuiltSpecs["refused"] = []) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[][] = [];
  return {
    out,
    err,
    asked,
    deps: {
      config: config(),
      build: async (_config: AtomicAgentConfig, specs: ReadonlyArray<{ spec: string }>) => {
        asked.push(specs.map((s) => s.spec));
        const map = new Map(Object.entries(providers).filter(([spec]) => specs.some(s => s.spec === spec)).map(([spec, provider]) => {
          const [id, modelId] = spec.split(":") as [string, string];
          const handle: LlmProvider = {
            ...provider, id, chatModelId: modelId, textRequestBaseUrl: id === "judge" ? JUDGE_URL : BASE_URL,
            supportsRequestBudget: provider.supportsRequestBudget ?? true,
            async complete(request) {
              request.beforeSend?.();
              const body = {
                model: modelId, max_tokens: request.maxTokens,
                messages: [{ role: "user", content: request.prompt }],
              };
              request.requestBudget?.beforeSend(body);
              return provider.complete(request);
            },
          };
          return [spec, handle] as const;
        }));
        return { providers: map, refused };
      },
      write: (t: string) => out.push(t),
      writeErr: (t: string) => err.push(t),
    },
  };
}

describe("Council admission", () => {
  it.each([
    ["question", "--models", "p:model", "--judge", "p:model", "--budget-usd", "1"],
    ["question", "--consent", "--budget-usd", "1"],
    ["question", "--models", "p:model", "--judge", "p:model", "--consent"],
  ])("requires explicit selection, consent and a shared budget before building providers", async (...args) => {
    const h = harness({ "p:model": model("answer", []) });
    expect(await runModelsCouncil(args, h.deps)).toBe(2);
    expect(h.asked).toEqual([]);
  });
});

describe("Council budget and policy", () => {
  const membersAndJudge = ["q", "--models", "or:a,or:b", "--judge", "judge:j"];
  it("uses the settled cost of both concurrent members before admitting the judge", async () => {
    const billed = (name: string) => fakeProvider(name, "native_tools", async () => ({
      ...result(name), usage: { promptTokens: 10, completionTokens: 3, totalTokens: 13, costUsd: 0.25 },
    }));
    const judge = vi.fn(async () => result(JUDGE_REPLY));
    const h = harness({ "or:a": billed("A"), "or:b": billed("B"), "judge:j": fakeProvider("judge", "native_tools", judge) });
    expect(await runModelsCouncil([...membersAndJudge, "--consent", "--budget-usd", "0.75"], h.deps)).toBe(1);
    expect(judge).not.toHaveBeenCalled();
    expect(h.out.join("")).toContain("== or:a");
    expect(h.out.join("")).toContain("== or:b");
    expect(h.err.join("")).toContain("shared spend cap reached");
  });

  it("rejects before a member sends when its full input window cannot be reserved", async () => {
    const seen: CompletionRequest[] = [];
    const h = harness({ "or:a": model("a", seen), "or:b": model("b", seen), "judge:j": model("judge", seen) });
    expect(await runModelsCouncil([...membersAndJudge, "--consent", "--budget-usd", "0.2"], h.deps)).toBe(1);
    expect(seen).toEqual([]);
  });

  it("blocks the whole council when the inherited policy does not allow the judge", async () => {
    const h = harness({});
    const policy = makeProviderPolicy({ key: "fixture", matchedDir: process.cwd(), allowedProviders: ["or"] });
    const status = await runWithProviderPolicy(policy, () => runModelsCouncil([...membersAndJudge, ...consent], h.deps));
    expect(status).toBe(1);
    expect(h.asked).toEqual([]);
  });

  it("refuses a configured private host when the current folder allows only its provider id", async () => {
    const h = harness({});
    const original = h.deps.config;
    h.deps.config = {
      ...original,
      projects: { ...original.projects, constraints: { [process.cwd()]: { allowedProviders: ["or", "judge"] } } },
      llm: { ...original.llm!, providers: original.llm!.providers!.map(entry =>
        entry.id === "judge" ? { ...entry, baseUrl: "https://gpu.fixture.lan" } : entry) },
    };
    expect(await runModelsCouncil([...membersAndJudge, ...consent], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
  });

  it("blocks remote links before provider construction while offline", async () => {
    const h = harness({});
    h.deps.config = { ...h.deps.config, network: { offline: true } };
    expect(await runModelsCouncil([...membersAndJudge, ...consent], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
    expect(h.err.join("")).toContain("offline mode");
  });

  it("does not open a second spend ledger when the daily ceiling is configured", async () => {
    const h = harness({});
    const original = h.deps.config;
    h.deps.config = {
      ...original,
      llm: { ...original.llm!, costTracking: { enabled: true, showInStatusBar: true, dailyResetHourUtc: 0, dailyLimitUsd: 2 } },
    };
    expect(await runModelsCouncil([...membersAndJudge, ...consent], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
    expect(h.err.join("")).toContain("shared daily spend ledger");
  });

  it("does not accept an agent child flag as the operator's consent", async () => {
    vi.stubEnv("ATOMIC_AGENT_TOOL_CHILD", "");
    const h = harness({});
    expect(await runModelsCouncil([...membersAndJudge, ...consent], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
  });

  it("does not issue the judge request after cancellation", async () => {
    const controller = new AbortController();
    const seen: CompletionRequest[] = [];
    const cancels = fakeProvider("or", "native_tools", async () => {
      controller.abort();
      return result("answer");
    });
    const h = harness({ "or:a": cancels, "or:b": model("b", []), "judge:j": model("judge", seen) });
    expect(await runModelsCouncil([...membersAndJudge, ...consent], { ...h.deps, signal: controller.signal })).toBe(1);
    expect(seen).toEqual([]);
  });

  it("masks each wire request and clamps the judge after settling the members", async () => {
    const setup = config();
    setup.llm = {
      ...setup.llm!,
      providers: setup.llm!.providers.map(entry => entry.id === "judge" ? { ...entry, kind: "anthropic" } : entry),
    };
    setup.privacy = { shield: { enabled: true } };
    const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seen.push({ url, body });
      if (body.model === "j") {
        return Response.json({
          id: "fixture-judge", type: "message", role: "assistant", model: "j", stop_reason: "end_turn",
          content: [{ type: "text", text: JUDGE_REPLY }], usage: { input_tokens: 10, output_tokens: 3 },
        });
      }
      return Response.json({
        model: body.model,
        choices: [{ finish_reason: "stop", message: { content: `answer contains ${SECRET}` } }],
        usage: { prompt_tokens: 16_000, completion_tokens: 900, total_tokens: 16_900 },
      });
    }));
    const code = await runModelsCouncil([`question contains ${SECRET}`, ...membersAndJudge.slice(1), "--consent", "--budget-usd", "0.79"], {
      config: setup, write: vi.fn(), writeErr: vi.fn(),
    });
    expect(code).toBe(0);
    expect(seen.map(request => request.url)).toEqual([
      `${BASE_URL}/v1/chat/completions`, `${BASE_URL}/v1/chat/completions`, `${JUDGE_URL}/v1/messages`,
    ]);
    for (const { body } of seen) {
      expect(JSON.stringify(body)).not.toContain(SECRET);
      expect(body.tools).toBeUndefined();
      expect(body.max_completion_tokens ?? body.max_tokens).toBe(body.model === "j" ? 1300 : 2048);
    }
    const judgeBody = JSON.stringify(seen[2]?.body.messages);
    expect(judgeBody).toContain("### Answer A");
    expect(judgeBody).toContain("### Answer B");
    expect(judgeBody).toContain("answer contains");
  });
  it("cancels the judge's actual HTTP send and does not retry it", async () => {
    const controller = new AbortController();
    const seen: string[] = [];
    let judgeSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      seen.push(body.model);
      if (body.model === "j") {
        judgeSignal = init?.signal ?? undefined;
        controller.abort();
        judgeSignal?.throwIfAborted();
      }
      return Response.json({
        model: body.model,
        choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }],
        usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
      });
    }));
    const write = vi.fn<(text: string) => void>();
    expect(await runModelsCouncil([...membersAndJudge, ...consent, "--json"], {
      config: config(), signal: controller.signal, write, writeErr: vi.fn(),
    })).toBe(1);
    expect(seen).toEqual(["a", "b", "j"]);
    expect(judgeSignal?.aborted).toBe(true);
    expect(JSON.parse(write.mock.calls[0]![0])).toMatchObject({ judgeError: "Council model call cancelled or timed out." });
  });

});

describe("Council peer stages", () => {
  const request = ["fixture question", "--models", "or:a*2,or:b", "--judge", "judge:j", "--chairman", "judge:j", "--rank"];
  it("quotes all selected stages without building a handle or sending", async () => {
    const h = harness({});
    expect(await runModelsCouncil([...request, "--dry-run", "--json"], h.deps)).toBe(0);
    expect(h.asked).toEqual([]);
    const quote = JSON.parse(h.out.join(""));
    expect(quote.forecast).toMatchObject({ calls: 8, unpriced: [] });
  });

  it("refuses an unaffordable quote or an unpriced chairman before construction", async () => {
    const h = harness({});
    expect(await runModelsCouncil([...request, "--consent", "--max-usd", "0.10"], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
    expect(h.err.join("")).toContain("nothing was sent");
    const unknownChairman = request.map((flag, i) => request[i - 1] === "--chairman" ? "judge:unknown" : flag);
    expect(await runModelsCouncil([...unknownChairman, "--consent", "--max-usd", "5"], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
    expect(h.err.join("")).toContain("verified pricing for every model");
  });

  it("runs the explicit repeated seats, peer reviews, judge and chairman", async () => {
    const member: CompletionRequest[] = [];
    const judge: CompletionRequest[] = [];
    const h = harness({ "or:a": model("A", member), "or:b": model("B", member), "judge:j": model("final", judge) });
    expect(await runModelsCouncil([...request, "--consent", "--budget-usd", "5", "--json"], h.deps)).toBe(0);
    expect(member).toHaveLength(6);
    expect(judge).toHaveLength(2);
    expect(judge.map(call => call.maxTokens)).toEqual([2048, 3072]);
    expect(member.map(call => call.maxTokens)).toEqual([2048, 2048, 2048, 1024, 1024, 1024]);
    expect(member.slice(0, 3).map(call => call.temperature)).toEqual([undefined, 0.7, undefined]);
    const report = JSON.parse(h.out.join(""));
    expect(report.seats.map((seat: { id: string }) => seat.id)).toEqual(["or:a #1", "or:a #2", "or:b"]);
    expect(report.rankings).toHaveLength(3);
    expect(report.rankings.every((ranking: { ranker: string; order: string[] }) => !ranking.order.includes(ranking.ranker))).toBe(true);
    expect(report.chairman).toEqual({ model: "judge:j", text: "final" });
  });
  it.each([
    { title: "multibyte member prompt", question: "界".repeat(8000), stages: [], maxUsd: "1.25", seats: "or:a,or:b" },
    { title: "ranker and chairman frames", question: "q", stages: ["--rank", "--chairman", "judge:j"], maxUsd: "4", seats: "or:a*2,or:b" },
  ])("rejects a $title bound before building or sending", async ({ question, stages, maxUsd, seats }) => {
    const seen: CompletionRequest[] = [];
    const h = harness({ "or:a": model("A", seen), "or:b": model("B", seen), "judge:j": model("judge", seen) });
    const original = h.deps.config;
    h.deps.config = {
      ...original,
      llm: { ...original.llm!, providers: original.llm!.providers.map(entry => ({
        ...entry,
        ...(entry.userModels === undefined ? {} : { userModels: entry.userModels.map(model => ({
          ...model, contextWindow: 1000, pricing: { input: 100, output: 0 },
        })) }),
      })) },
    };
    expect(await runModelsCouncil([question, "--models", seats, "--judge", "judge:j",
      ...stages, "--consent", "--max-usd", maxUsd], h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
    expect(seen).toEqual([]);
    expect(h.err.join("")).toContain("nothing was sent");
  });

  it("admits every planned stage when --max-usd equals the quoted ceiling", async () => {
    const seen: CompletionRequest[] = [];
    const h = harness({ "or:a": model("A", seen), "or:b": model("B", seen), "judge:j": model("judge", seen) });
    expect(await runModelsCouncil([...request, "--dry-run", "--json"], h.deps)).toBe(0);
    const { forecast } = JSON.parse(h.out[0]!);
    expect(forecast.typicalUsd).toBeLessThan(forecast.maxUsd);
    expect(h.asked).toEqual([]);
    expect(await runModelsCouncil([...request, "--consent", "--max-usd", String(forecast.maxUsd)], h.deps)).toBe(0);
    expect(seen).toHaveLength(8);
  });

  it("uses the same physical cap for peer reviews and synthesis after the members settle", async () => {
    const seen: CompletionRequest[] = [];
    const billed = (name: string) => fakeProvider(name, "native_tools", async (call) => {
      seen.push(call);
      const content = isJudgePrompt(call) ? JUDGE_REPLY : name;
      return { ...result(content), usage: { promptTokens: 10, completionTokens: 3, totalTokens: 13, costUsd: 0.25 } };
    });
    const h = harness({ "or:a": billed("A"), "or:b": billed("B"), "judge:j": billed("judge") });
    expect(await runModelsCouncil([...request, "--consent", "--budget-usd", "1.10", "--json"], h.deps)).toBe(1);
    expect(seen).toHaveLength(4);
    expect(seen.slice(3).map(isJudgePrompt)).toEqual([true]);
    const report = JSON.parse(h.out.join(""));
    expect(report.rankings).toHaveLength(3);
    expect(report.rankings.every((item: { error: string }) => item.error === "Council shared spend cap reached.")).toBe(true);
    expect(report.chairman).toEqual({ model: "judge:j", error: "Council shared spend cap reached." });
  });

});

describe("models council (ATO-2232)", () => {
  it("asks every model, then the selected member judges and the summary is printed under model names", async () => {
    const seenA: CompletionRequest[] = [];
    const seenB: CompletionRequest[] = [];
    const h = harness({ "or:a": model("Postgres", seenA), "or:b": model("SQLite", seenB) });
    const code = await runModelsCouncil(["which", "db?", "--models", "or:a,or:b", "--judge", "or:a", ...consent], h.deps);
    expect(code).toBe(0);
    expect(h.asked).toEqual([["or:a", "or:b"]]);
    expect(seenA.map((r) => isJudgePrompt(r))).toEqual([false, true]);
    expect(seenB.map((r) => isJudgePrompt(r))).toEqual([false]);
    expect(seenA[0]!.prompt).toBe("which db?");
    const judgePrompt = String(seenA[1]!.prompt);
    expect(judgePrompt).toContain("### Answer A\nPostgres");
    expect(judgePrompt).toContain("### Answer B\nSQLite");
    expect(judgePrompt).not.toContain("or:b");
    const text = h.out.join("");
    expect(text).toMatch(/== or:a \(\d+ ms\) ==\nPostgres\n\n== or:b \(\d+ ms\) ==\nSQLite\n/);
    expect(text).toContain("== Council summary (judge: or:a) ==");
    expect(text).toContain("Disagree\n  - A says Postgres, B says SQLite");
    expect(text).toContain("  or:a\n    - replication\n  or:b\n    (nothing)");
  });

  it("builds a --judge outside --models and lets it judge without answering", async () => {
    const seenJudge: CompletionRequest[] = [];
    const h = harness({
      "or:a": model("Postgres", []),
      "or:b": model("SQLite", []),
      "judge:j": model("unused", seenJudge),
    });
    const code = await runModelsCouncil(["which db?", "--models", "or:a,or:b", "--judge", "judge:j", "--json", ...consent], h.deps);
    expect(code).toBe(0);
    expect(h.asked).toEqual([["or:a", "or:b", "judge:j"]]);
    expect(seenJudge).toHaveLength(1);
    expect(isJudgePrompt(seenJudge[0]!)).toBe(true);
    const report = JSON.parse(h.out.join(""));
    expect(report.judge).toBe("judge:j");
    expect(report.answers.map((a: { model: string }) => a.model)).toEqual(["or:a", "or:b"]);
    expect(report.summary).toMatchObject({ agree: ["SQL is fine"], unique: { "or:a": ["replication"], "or:b": [] } });
  });

  it("keeps the --council alias and consent flags out of the question", async () => {
    const seen: CompletionRequest[] = [];
    const h = harness({ "or:a": model("Postgres", seen) });
    expect(await runModelsCouncil(["--council", "which", "--judge", "or:a", "db?", "--models", "or:a", ...consent], h.deps)).toBe(0);
    expect(seen[0]?.prompt).toBe("which db?");
  });

  it("skips the judge when only one model answered", async () => {
    const seenA: CompletionRequest[] = [];
    const down = fakeProvider("p", "native_tools", async () => {
      throw new Error("401");
    });
    const h = harness({ "or:a": model("Postgres", seenA), "or:b": down });
    const code = await runModelsCouncil(["q", "--models", "or:a,or:b", "--judge", "or:a", ...consent], h.deps);
    expect(code).toBe(0);
    expect(seenA).toHaveLength(1);
    expect(h.err.join("")).toContain("only one answer; nothing to compare");
    expect(h.out.join("")).not.toContain("Council summary");
  });

  it("prints the answers and exits 1 when the judge fails", async () => {
    const h = harness({ "or:a": model("Postgres", [], new Error("rate limited")), "or:b": model("SQLite", []) });
    const code = await runModelsCouncil(["q", "--models", "or:a,or:b", "--judge", "or:a", ...consent], h.deps);
    expect(code).toBe(1);
    expect(h.err.join("")).toContain("judge failed: Council model call refused or failed.");
    expect(h.err.join("")).not.toContain("rate limited");
    expect(h.out.join("")).toContain("SQLite");
  });

  it("needs a question", async () => {
    const h = harness({});
    expect(await runModelsCouncil(["--models", "or:a,or:b"], h.deps)).toBe(2);
    expect(h.asked).toEqual([]);
  });

  it("exits 1 when no model could be built", async () => {
    const h = harness({}, [{ spec: "nope", reason: "no provider" }]);
    expect(await runModelsCouncil(["q", "--models", "or:a", "--judge", "or:a", ...consent], h.deps)).toBe(1);
    expect(h.err.join("")).toContain("could not verify the selected model");
  });
});

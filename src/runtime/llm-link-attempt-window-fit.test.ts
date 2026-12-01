import { WorkerRunCollector } from "../tools/fusion/worker-result.js";
import { sampleTokensPerSecond, workerSpeedSample } from "../tools/fusion/leg-speed.js";
import { ProviderFallbackChain, DEFAULT_FALLBACK_TIMING } from "../llm/fallback/index.js";
import { createFallbackCompleter, createFallbackStreamer, type FallbackSeamDeps } from "./llm-fallback-seam.js";
import { runInitialCompletion } from "../agent/step/step-inference.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetConfigCache } from "../config/index.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { SlotManager } from "../llm/slot-manager.js";
import { ContextWindowTooSmallError } from "../llm/reliability/context-window-too-small.js";
import type { CompletionRequest } from "../llm/provider/completion-types.js";
import { fakeAnswer, fakeProvider } from "../llm/provider/fake-provider.fixture.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { createEmptySessionState } from "../session/session-state.js";
import type { ToolDescriptor } from "../prompt/stable-prefix.js";
import type { StepContext, StepDependencies } from "../agent/step/step-contract.js";
import { prepareStepInference } from "../agent/step/step-inference.js";
import { completeOnLink, openStreamOnLink } from "./llm-link-attempt.js";

/**
 * ATO-1678, through the real attempt path: a local primary falls over to
 * a local link with a smaller window. The step's prompt carries no
 * `contextBudget` (only a cloud prompt sets one), so the link used to get
 * the primary's prompt unchecked and overflow. Now a smaller known window
 * rebuilds the prompt through `prepareForLink`, whose window check refuses
 * a link the tools alone fill.
 */

afterEach(() => resetConfigCache());

const BIG_SCHEMA = `{ ${Array.from({ length: 60 }, (_, i) => `field${i}: string`).join(", ")} }`;
const MANY_TOOLS: ToolDescriptor[] = Array.from({ length: 40 }, (_, i) => ({
  name: `mcp.server.tool_${i}`,
  summary: `Tool number ${i} from a connected MCP server, with a long description of what it does.`,
  argsSchema: BIG_SCHEMA,
}));

function localStep(): { ctx: StepContext; deps: StepDependencies } {
  return {
    ctx: {
      session: {
        ...createEmptySessionState({ id: "link-window-fit", workingDir: "/fixture" }),
        turns: [{ kind: "user", text: "do it", at: 1 }],
      },
      toolDescriptors: MANY_TOOLS,
      skillCatalog: [],
      capabilities: {
        platform: "win32", arch: "x64", browserChannel: "chrome",
        workingDir: "/fixture", hasClipboard: false, hasWmctrl: false,
        hasNotifications: false,
      },
      stepIndex: 1,
      signal: new AbortController().signal,
    },
    deps: {
      registry: new ToolRegistry(),
      slotManager: new SlotManager(1),
      profile: PLAIN_INSTRUCT_PROFILE,
      grammar: 'root ::= "fixture"',
      toolTransport: "native_tools",
      toolCallAdapter: null,
      supportsSlotAffinity: false,
      contextWindow: 262_144,
      profileWindowApplies: false,
      // Both links local: no provider entry marks either as cloud.
      modelModePolicy: { activeProviderId: "primary", providers: [] },
      modelMode: { mode: "local", source: "provider", providerId: "primary", modelId: null },
      llmComplete: async () => { throw new Error("not called"); },
    },
  };
}

function linkDeps(contextWindow: number) {
  const requests: CompletionRequest[] = [];
  const provider = fakeProvider("native_tools", "native_tools", async (request) => {
    requests.push(request);
    return fakeAnswer("native_tools");
  });
  return {
    requests,
    deps: { resolveSlice: () => ({ provider, transport: "native_tools" as const, contextWindow }) },
  };
}

describe("a local fallback link on a smaller window (ATO-1678)", () => {
  it("is refused before the request when the tools fill its window, unary and streamed", async () => {
    const { ctx, deps } = localStep();
    const { llmParams } = prepareStepInference(ctx, deps);
    expect(llmParams.contextBudget).toBeUndefined();
    const small = linkDeps(4096);
    await expect(completeOnLink(small.deps, llmParams, "small")).rejects.toBeInstanceOf(ContextWindowTooSmallError);
    await expect(openStreamOnLink(small.deps, llmParams, "small")).rejects.toBeInstanceOf(ContextWindowTooSmallError);
    expect(small.requests).toHaveLength(0);
  });

  it("keeps the prompt as built on a link with the same window", async () => {
    const { ctx, deps } = localStep();
    const { llmParams } = prepareStepInference(ctx, deps);
    const same = linkDeps(262_144);
    await completeOnLink(same.deps, llmParams, "primary");
    expect(same.requests).toHaveLength(1);
    expect(same.requests[0]?.prompt).toBe(llmParams.prompt);
  });
});


describe("W40.2a main2 window-fit and R10 boundary", () => {
  it.each([false, true])("rebuilds the attempted local prompt and excludes synchronous I/O (stream=%s)", async streaming => {
    const { ctx, deps } = localStep();
    let clock = 0;
    const collector = new WorkerRunCollector({ now: () => clock });
    const windows: Array<number | null | undefined> = [];
    deps.onEvent = event => {
      if (event.type === "prompt_built") windows.push(event.prompt.contextWindow);
      if (event.type === "llm_completed") clock += 250; // Late observer work.
      collector.observe({ type: "llm_event", event });
    };
    const requests: CompletionRequest[] = [];
    const provider = fakeProvider("primary", "native_tools", async request => {
      requests.push(request); clock += 2_000;
      const result = fakeAnswer("primary");
      return { ...result, timing: { ...result.timing, predictedMs: 0, predictedTokens: 60 },
        usage: { promptTokens: 10, completionTokens: 60, totalTokens: 70 } };
    });
    const finish = vi.fn(() => { clock += 250; });
    const history = vi.fn(() => { clock += 500; });
    const metered = vi.fn();
    const seam: FallbackSeamDeps = {
      fallbackChain: new ProviderFallbackChain({ resolve: () => ({ chain: ["primary"], timing: DEFAULT_FALLBACK_TIMING }) }),
      resolveSlice: () => ({ provider, transport: "native_tools", contextWindow: 65_536 }),
      requestBudget: () => ({ softBound: false, beforeSend() {}, onResponse() {}, finish }),
      recordUnaryUsage: metered, recordStreamUsage: metered, observeCompletion: () => history,
    };
    deps.llmComplete = createFallbackCompleter(seam);
    if (streaming) deps.llmCompleteStream = createFallbackStreamer(seam);
    const prepared = prepareStepInference(ctx, deps);
    expect(prepared.llmParams.promptWindow).toBe(262_144);
    expect(prepared.llmParams.contextBudget).toBeUndefined();
    prepared.llmParams.providerId = "primary";
    clock += 700; // Excluded when the actual attempt rebuilds its prompt.
    await runInitialCompletion({ ctx, deps, ...prepared });
    expect(windows).toEqual([262_144, 65_536]);
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toHaveProperty("onTransportCompleted");
    expect(finish).toHaveBeenCalledOnce(); expect(history).toHaveBeenCalledOnce(); expect(metered).toHaveBeenCalledOnce();
    expect(clock).toBe(3_700); // Transport, settlement, history and observer all completed.
    const result = collector.finish({ id: "fit-clock", title: "fit-clock", reason: "reply", stepCount: 1, durationMs: clock });
    expect(result.usage?.completionTokens).toBe(60);
    const speed = workerSpeedSample(result);
    expect(speed).toMatchObject({ tokens: 60, ms: 2_000, basis: "request-wall" });
    expect(sampleTokensPerSecond(speed!)).toBe(30);
  });

  it.each([false, true])("refuses an unfit attempted window before send/accounting/boundary (stream=%s)", async streaming => {
    const { ctx, deps } = localStep();
    const collector = new WorkerRunCollector({ now: () => 0 });
    deps.onEvent = event => collector.observe({ type: "llm_event", event });
    const send = vi.fn(async () => fakeAnswer("primary"));
    const provider = fakeProvider("primary", "native_tools", send);
    const finish = vi.fn(); const history = vi.fn(); const meter = vi.fn();
    const seam: FallbackSeamDeps = {
      fallbackChain: new ProviderFallbackChain({ resolve: () => ({ chain: ["primary"], timing: DEFAULT_FALLBACK_TIMING }) }),
      resolveSlice: () => ({ provider, transport: "native_tools", contextWindow: 4096 }),
      requestBudget: () => ({ softBound: false, beforeSend() {}, onResponse() {}, finish }),
      recordUnaryUsage: meter, recordStreamUsage: meter, observeCompletion: () => history,
    };
    deps.llmComplete = createFallbackCompleter(seam);
    if (streaming) deps.llmCompleteStream = createFallbackStreamer(seam);
    const prepared = prepareStepInference(ctx, deps); prepared.llmParams.providerId = "primary";
    await expect(runInitialCompletion({ ctx, deps, ...prepared })).rejects.toBeInstanceOf(ContextWindowTooSmallError);
    expect(send).not.toHaveBeenCalled(); expect(finish).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled(); expect(meter).not.toHaveBeenCalled();
    expect(collector.finish({ id: "unfit", title: "unfit", reason: "reply", stepCount: 1, durationMs: 0 }).generation).toBeUndefined();
  });
});

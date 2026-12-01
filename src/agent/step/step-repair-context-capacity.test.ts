import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../../config/index.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import type { ModelModePolicy, ResolvedModelMode } from "../../llm/model-mode.js";
import { assertContextCapacity } from "../../llm/provider/context-capacity.js";
import type { CompletionRequest } from "../../llm/provider/completion-types.js";
import { fakeAnswer, fakeProvider } from "../../llm/provider/fake-provider.fixture.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { estimateTokens } from "../../prompt/token-budget.js";
import { completeOnLink } from "../../runtime/llm-link-attempt.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import type { StepContext, StepDependencies } from "./step-contract.js";
import { prepareStepInference } from "./step-inference.js";
import { prepareStepRepair } from "./step-parsing.js";

const config = getConfig();
const originalCompact = config.agent.prompt.compact;
const originalTemplate = config.localModels.useServerTemplate;
afterEach(() => {
  config.agent.prompt.compact = originalCompact;
  config.localModels.useServerTemplate = originalTemplate;
});

function fixture() {
  config.agent.prompt.compact = "off";
  config.localModels.useServerTemplate = "on";
  const mode: ResolvedModelMode = { mode: "cloud", source: "provider", providerId: "inert", modelId: null };
  const policy: ModelModePolicy = { activeProviderId: "inert", providers: [
    { id: "inert", mode: "cloud", modelId: null, models: {} },
  ] };
  const ctx: StepContext = {
    session: createEmptySessionState({ id: "capacity-review", workingDir: "/fixture" }),
    toolDescriptors: [], skillCatalog: [],
    capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
      hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    stepIndex: 1, signal: new AbortController().signal, maxTokens: 2048,
  };
  ctx.session.turns = [{ kind: "user", text: "hello", at: 1 }];
  const deps: StepDependencies = { registry: new ToolRegistry(), slotManager: new SlotManager(1),
    profile: PLAIN_INSTRUCT_PROFILE, grammar: 'root ::= "fixture"', toolTransport: "grammar",
    toolCallAdapter: null, supportsSlotAffinity: false, llmComplete: async () => fakeAnswer("inert"),
    contextWindow: 131072, modelModePolicy: policy, modelMode: mode };
  const prepared = prepareStepInference(ctx, deps);
  const linkOptions = { modelMode: mode, transport: "grammar" as const, contextWindow: 131072, maxTokens: 1024 };
  const original = prepared.llmParams.prepareForLink!(linkOptions);
  // Fill the known window exactly before the repair notice is added.
  const tightWindow = estimateTokens(original.prompt + "[]") + 1024 + 1024;
  const before = prepared.llmParams.prepareForLink!({ ...linkOptions, contextWindow: tightWindow });
  assertContextCapacity(before.prompt + "[]", before.contextBudget!);
  const request = prepareStepRepair({ ctx, deps, ...prepared,
    parsed: { ok: false, error: new Error("fixture invalid") },
    assumesOpenReasoning: () => false, onRetryReasoning: () => {},
  }).buildRequest();
  const physicalSend = vi.fn(async (_request: CompletionRequest) => fakeAnswer("inert"));
  const provider = fakeProvider("inert", "grammar", physicalSend);
  const run = (window: number) => completeOnLink({ resolveSlice: () => ({
    provider, transport: "grammar", contextWindow: window,
  }) }, request, "inert");
  return { run, tightWindow, physicalSend, ctx };
}

describe("repair context admission after the actual-link rebuild", () => {
  it("rejects a notice that no longer fits before any physical send", async () => {
    const f = fixture();
    await expect(f.run(f.tightWindow)).rejects.toThrow("Full cloud context exceeds context window");
    expect(f.physicalSend).not.toHaveBeenCalled();
  });

  it("sends once when the complete repair fits, preserving the cap and signal", async () => {
    const f = fixture();
    await f.run(131072);
    expect(f.physicalSend).toHaveBeenCalledOnce();
    const request = f.physicalSend.mock.calls[0]![0];
    expect(request.chat!.user).toContain("### tool-call-repair");
    expect(request.prompt.split("### tool-call-repair")).toHaveLength(2);
    expect(request.contextBudget!.replyReserve).toBe(1024);
    expect(request.maxTokens).toBe(1024);
    expect(request.signal).toBe(f.ctx.signal);
    assertContextCapacity(request.prompt + "[]", request.contextBudget!);
  });
});

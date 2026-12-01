import { describe, expect, it, vi } from "vitest";
import { GEMMA4_THINK_PROFILE, PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE } from "../../llm/model-profile.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { estimateTokens } from "../../prompt/token-budget.js";
import type { LlmStreamParams } from "./step-contract.js";
import { prepareStepRepair, type StepRepairArgs } from "./step-parsing.js";

/**
 * ATO-1676 (Sentry CLI-R6 / CLI-QX): on a grammar link that renders
 * through the model's own chat template, the provider sends
 * `head + chat.user + foot` and never reads `prompt`. The one-shot repair
 * rewrote `prompt` only, so the repair went out as the failed request
 * byte for byte and came back empty again.
 */
const TAIL = "### conversation\nuser: hi\n\n### respond\nRespond now.\n";

function repairArgs(llmParams: LlmStreamParams): StepRepairArgs {
  return {
    ctx: {
      session: createEmptySessionState({ id: "repair-template", workingDir: "/fixture" }),
      stepIndex: 0,
    } as unknown as StepRepairArgs["ctx"],
    deps: {
      profile: PLAIN_INSTRUCT_PROFILE,
      toolTransport: "grammar",
    } as unknown as StepRepairArgs["deps"],
    prompt: { text: `PREFIX\n${TAIL}` } as unknown as StepRepairArgs["prompt"],
    slot: { cacheReused: false },
    llmParams,
    grammarPrompt: undefined,
    promptCarriesPrefill: false,
    thinkingOff: false,
    replyCap: 2048,
    parsed: { ok: false, error: new Error("tool-call body is empty") },
    assumesOpenReasoning: () => false,
    onRetryReasoning: () => {},
  };
}

function baseParams(withChat: boolean): LlmStreamParams {
  return {
    prompt: `PREFIX\n${TAIL}`,
    slotId: -1,
    ...(withChat
      ? { chat: { system: "PREFIX", user: TAIL, prefixHash: "hash-1" } }
      : {}),
  } as unknown as LlmStreamParams;
}

describe("one-shot repair on the chat-template path", () => {
  it("carries the repair notice in chat.user, the part the provider renders", () => {
    const request = prepareStepRepair(repairArgs(baseParams(true))).buildRequest();
    expect(request.chat).toBeDefined();
    expect(request.chat!.user).not.toBe(TAIL);
    expect(request.chat!.user.startsWith(TAIL.trimEnd())).toBe(true);
    expect(request.chat!.user).toContain("### tool-call-repair");
    expect(request.chat!.user).toContain("reason: tool-call body is empty");
    expect(request.chat!.user).toContain("Emit a corrected JSON array only.");
  });

  it("keeps the stable prefix and its cache key untouched", () => {
    const request = prepareStepRepair(repairArgs(baseParams(true))).buildRequest();
    expect(request.chat!.system).toBe("PREFIX");
    expect(request.chat!.prefixHash).toBe("hash-1");
  });

  it("asks the same thing on both prompt shapes", () => {
    const request = prepareStepRepair(repairArgs(baseParams(true))).buildRequest();
    const notice = (text: string): string => text.slice(text.indexOf("### tool-call-repair"));
    expect(notice(request.chat!.user)).toBe(notice(request.prompt));
  });

  it("adds no chat parts to a request that had none", () => {
    const request = prepareStepRepair(repairArgs(baseParams(false))).buildRequest();
    expect(request.chat).toBeUndefined();
    expect(request.prompt).toContain("### tool-call-repair");
  });

  it("rejects an oversized repair even when no link rebuild callback exists", () => {
    const params = baseParams(true);
    params.contextBudget = { window: estimateTokens(params.prompt + "[]") + 1024 + 1024, replyReserve: 1024 };
    expect(() => prepareStepRepair(repairArgs(params)).buildRequest()).toThrow("Full cloud context exceeds context window");
  });

  it.each([QWEN_THINK_PROFILE, GEMMA4_THINK_PROFILE])("preserves template thinking, cancellation and caps: $id", profile => {
    const params = baseParams(true);
    const controller = new AbortController();
    params.signal = controller.signal;
    params.maxOutputTokens = 1500;
    params.budgetOwnerSessionId = "fixture-owner";
    params.chat!.enableThinking = false;
    const args = repairArgs(params);
    args.deps.profile = profile;
    args.thinkingOff = true;
    args.grammarSkipped = true;
    const request = prepareStepRepair(args).buildRequest();
    expect(request.chat!.user).toContain("### tool-call-repair");
    expect(request.chat!.user.trimEnd().endsWith("Respond now.")).toBe(true);
    expect(request.chat!.enableThinking).toBe(false);
    expect(request.chat!.system).toBe(params.chat!.system);
    expect(request.chat!.prefixHash).toBe(params.chat!.prefixHash);
    expect(request.signal).toBe(controller.signal);
    expect(request.maxTokens).toBe(1024);
    expect(request.maxOutputTokens).toBe(1500);
    expect(request.budgetOwnerSessionId).toBe("fixture-owner");
  });
  for (const transport of ["grammar", "native_tools"] as const) {
    it(`keeps the notice after the fork rebuilds the actual ${transport} link`, () => {
      const params = baseParams(true);
      const budget = { window: 4096, replyReserve: 1024 };
      const messages = { system: "PREFIX", turns: [], droppedSummary: null, tail: TAIL };
      const rebuild = vi.fn(() => ({
        prompt: `PREFIX\n${TAIL}`, messages,
        chat: transport === "grammar" ? params.chat : undefined,
        contextBudget: budget, grammar: "link grammar", toolChoice: "auto",
      }));
      params.prepareForLink = rebuild;
      const request = prepareStepRepair(repairArgs(params)).buildRequest();
      expect(rebuild).not.toHaveBeenCalled();
      const link = { modelMode: { mode: "local" }, transport, contextWindow: 4096, maxTokens: 1024 } as never;
      const rebuilt = request.prepareForLink!(link);
      expect(rebuild).toHaveBeenCalledExactlyOnceWith(link);
      expect(rebuilt.prompt).toContain("### tool-call-repair");
      expect(rebuilt.messages!.tail).toContain("### tool-call-repair");
      if (transport === "grammar") {
        expect(rebuilt.chat!.user).toContain("### tool-call-repair");
        expect(rebuilt.chat!.system).toBe("PREFIX");
        expect(rebuilt.chat!.prefixHash).toBe("hash-1");
        expect(rebuilt.chat!.user).toContain("Emit a corrected JSON array only.");
      } else {
        expect(rebuilt.chat).toBeUndefined();
        expect(rebuilt.messages!.tail).toContain("native function-calling interface");
        expect(rebuilt.messages!.tail).not.toContain("Emit a corrected JSON array only.");
      }
      expect(rebuilt.contextBudget).toBe(budget);
      expect(rebuilt.grammar).toBe("link grammar");
      expect(rebuilt.toolChoice).toBe("auto");
      expect(params.chat!.user).toBe(TAIL);
      expect(messages.tail).toBe(TAIL);
    });
  }

});

import { describe, expect, it } from "vitest";
import { ModelError } from "../../llm/index.js";
import { attachFailingLink, readFailingLink } from "../../llm/fallback/failed-attempts.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { AgentLoopEvent } from "../agent-contract.js";
import { recoverTurnStep, type TurnRecoveryContext } from "./turn-recovery.js";
import { createTurnLoopState } from "./turn-state.js";

const context = (modelMode: "local" | "cloud", overrides: Partial<TurnRecoveryContext> = {}): TurnRecoveryContext => ({
  state: createEmptySessionState({ id: "cut-sequence", workingDir: "/fixture" }),
  options: { maxSteps: 20, signal: new AbortController().signal }, stepIndex: 0,
  finalizationStep: false, noticeForThisStep: "existing notice", effectiveTransport: "native_tools",
  requestDeadline: { dispose() {}, fired: () => false }, resumesStoppedTask: false,
  taskStartedAt: Date.now(), durationCeilingMs: 1_000_000,
  providerWaitCfg: { enabled: false, maxWaitMs: 1 }, recoveryStepAvailable: () => true,
  modelMode, ...overrides,
});

const cut = (repetitive = false, window = false) => new ModelError("truncated", "inert cut", {
  transport: "native_tools", stage: "initial",
  truncation: { cause: window ? "context_window" : "reply_cap", promptTokens: 10,
    completionTokens: 8_192, requestedMaxTokens: 8_192, ...(repetitive ? { repetitive: true as const } : {}) },
});

describe("W10.3a retry sequence retains the fork budgets", () => {
  it.each([
    { pattern: [true, true, true], expected: "loop" },
    { pattern: [true, false, true], expected: "cut" },
    { pattern: [false, true, true], expected: "loop" },
    { pattern: [false, false, false], expected: "cut" },
  ])("cloud $pattern ends as $expected without a third retry", ({ pattern, expected }) => {
    const turn = createTurnLoopState();
    const events: AgentLoopEvent[] = [];
    const deps = { onEvent: (event: AgentLoopEvent) => events.push(event) };
    const first = cut(pattern[0]);
    expect(recoverTurnStep(first, context("cloud"), deps, turn)).toEqual({ kind: "retry_same" });
    expect(recoverTurnStep(cut(pattern[1]), context("cloud"), deps, turn)).toEqual({ kind: "retry_same" });
    expect(turn.truncationRetry).toMatchObject({ attempts: 2, original: first, maxTokens: 8_192 });
    const last = cut(pattern[2]);
    attachFailingLink(last, "fixture-provider");
    const decision = recoverTurnStep(last, context("cloud"), deps, turn);
    expect(decision.kind).toBe("failure");
    if (decision.kind !== "failure") return;
    expect(decision.runError).toMatchObject({ reason: "truncated", repeatedCut: expected, transport: "native_tools", stage: "initial", cause: last });
    expect(readFailingLink(decision.runError)).toBe("fixture-provider");
    expect(turn.truncationRetry?.original).toBe(first);
    expect(turn.truncationRetries).toBe(2);
    expect(events.filter(event => event.type === "completion_truncated")).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ type: "loop_failed", failure: {
      cause: expected === "loop" ? "repeating_output" : "reply_cut_off_repeated", action: "switch-model",
    } });
  });

  it("local repetition spends one held-cap retry", () => {
    const turn = createTurnLoopState();
    const first = cut(true);
    expect(recoverTurnStep(first, context("local"), {}, turn)).toEqual({ kind: "retry_same" });
    expect(turn.truncationRetry).toMatchObject({ attempts: 1, original: first, maxTokens: 8_192 });
    const decision = recoverTurnStep(cut(true), context("local"), {}, turn);
    expect(decision).toMatchObject({ kind: "failure", runError: { repeatedCut: "loop" } });
    expect(turn.truncationRetries).toBe(1);
  });

  it("a spent turn budget never invents a retry of the current step", () => {
    const turn = createTurnLoopState();
    turn.truncationRetries = 6;
    const decision = recoverTurnStep(cut(true), context("cloud"), {}, turn);
    expect(decision).toMatchObject({ kind: "failure", runError: { repeatedCut: "cut" } });
    if (decision.kind === "failure") expect(decision.runError.message).not.toContain("after the agent asked");
    expect(turn.truncationRetries).toBe(6);
  });

  it("cancellation and a full window keep the original error after prior cut retries", () => {
    for (const cancelled of [false, true]) {
      const turn = createTurnLoopState();
      const first = cut(true);
      recoverTurnStep(first, context("cloud"), {}, turn);
      recoverTurnStep(cut(true), context("cloud"), {}, turn);
      const controller = new AbortController();
      if (cancelled) controller.abort();
      const last = cut(true, !cancelled);
      const decision = recoverTurnStep(last, context("cloud", { options: { maxSteps: 20, signal: controller.signal } }), {}, turn);
      expect(decision).toMatchObject({ kind: "failure", cancelled });
      if (decision.kind === "failure") expect(decision.runError).toBe(last);
      expect(turn.truncationRetry?.original).toBe(first);
      expect(turn.truncationRetries).toBe(2);
    }
  });
});

import { it, expect } from "vitest";
import { prefixCap, smallerDocumentLink } from "./cloud-document.js";
import { createCompactionDefaults } from "../config/agent/compaction-config.js";
import { fakeAnswer } from "../llm/provider/fake-provider.fixture.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import type { BuildPromptInput } from "../prompt/build-prompt-types.js";
import { estimateTokens } from "../prompt/token-budget.js";
import { createContextCompaction } from "../runtime/context-compaction.js";
import { summaryRejection } from "../runtime/context-compaction-model.js";
import { TurnController } from "../runtime/turn-controller.js";
import { assistantReplyTurn, assistantToolCallTurn, toolResultTurn, userTurn } from "../session/conversation-turn.js";
import { createEmptySessionState, recordTurn, type SessionState } from "../session/session-state.js";

function input(session: SessionState, contextWindow = 128000): BuildPromptInput {
  return { session, contextWindow, completionMaxTokens: 16384, toolDescriptors: [], skillCatalog: [],
    modelMode: { mode: "cloud", source: "provider", providerId: "remote", modelId: "fixture" },
    capabilities: { platform: "linux", arch: "x64", workingDir: "/fixture", browserChannel: "chrome",
      hasClipboard: false, hasWmctrl: false, hasNotifications: false } };
}

it("prices incremental prefixes as the plain and escaped text, including split words and emoji", () => {
  for (const unit of ['中文\t "a b" \\', "👩‍💻🙂🚀🇮🇹🧑🏽‍💻❤️", "\t  \n", "aa  éà\r\n", "a ".repeat(20) + "한글"]) {
    const text = unit.repeat(250);
    for (const quota of [27, 128, 311, 1000, 2048]) {
      let lo = 0;
      let hi = Math.min(text.length, Math.ceil(quota * 3.6));
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const part = text.slice(0, mid);
        if (Math.max(estimateTokens(part, "cloud"), estimateTokens(JSON.stringify(part), "cloud")) <= quota) lo = mid;
        else hi = mid - 1;
      }
      expect(prefixCap(text, quota)).toBe(lo);
    }
  }
});

it("keeps the journal intact when a smaller link must omit a dense document", () => {
  const session = createEmptySessionState({ id: "switch", workingDir: "/fixture" });
  const tool = "os.fs.read_document";
  const summary = "文".repeat(200000);
  session.turns = [userTurn("read"), assistantToolCallTurn({ tool, args: { path: "sub dir/a.txt" } }),
    toolResultTurn({ tool, status: "ok", summary })];
  const primary = buildPrompt(input(session, 200000));
  session.cloudContext = primary.cloudContext;
  const smaller = input(session);
  const projected = smallerDocumentLink(buildPrompt(smaller), { input: smaller }, 200000);
  expect(projected.text).toContain("Document results omitted");
  expect(projected.text.includes(summary)).toBe(false);
  expect(buildPrompt(input(session, 200000)).text).toBe(primary.text);
});

it("compacts a dense conversation before overflow and keeps breathing room after a Chinese summary", async () => {
  let state = createEmptySessionState({ id: "chat", workingDir: "/fixture" });
  const summary = "摘要".repeat(250);
  const signal = new AbortController().signal;
  const cuts: number[] = [];
  const service = createContextCompaction({
    config: () => ({ ...createCompactionDefaults(), mode: "model" }),
    sessionStore: { load: () => state }, turnController: new TurnController(),
    complete: async () => fakeAnswer("remote", summary),
    route: () => ({ providerId: "remote", transport: "native_tools", serverTemplate: true }),
    persist: next => { state = next; }, emit: () => {}, sideCallSlotId: () => 2, promptInput: session => input(session),
  });
  const line = "打开项目文件并检查数值是否发生了变化。请保留空行和标点符号。\n";
  for (let i = 1; i <= 50; i++) {
    state = recordTurn(state, userTurn(line.repeat(200)));
    const previous = state.compaction;
    const job = service.control.beforeStep(input(state), { signal });
    if (job) state = await job;
    const prompt = buildPrompt(input(state));
    state = { ...state, cloudContext: prompt.cloudContext };
    if (state.compaction !== previous) {
      expect(state.compaction?.summary).toContain(summary);
      expect(prompt.tokens.compaction).toBeGreaterThanOrEqual(330);
      expect(i - (cuts.at(-1) ?? 0)).toBeGreaterThan(1);
      cuts.push(i);
    }
    // Offline reference for this fixture is 20 tokens per complete line.
    expect((prompt.text.split(line).length - 1) * 20 + 16384).toBeLessThan(128000);
    state = recordTurn(state, assistantReplyTurn("好。"));
  }
  expect(cuts.length).toBeGreaterThan(1);
  expect(summaryRejection(fakeAnswer("remote", summary), summary, 300, 2048, "cloud")).toMatch(/longer/);
  expect(summaryRejection(fakeAnswer("remote", summary), summary, 300, 2048, "local")).toBeNull();
});

it.each(["文".repeat(3000), "あ".repeat(3600)])("keeps a previously admissible summary at the higher cloud price %#", summary => {
  expect(estimateTokens(summary, "cloud")).toBeGreaterThan(2048);
  expect(summaryRejection(fakeAnswer("remote", summary), summary, 2048, 4096, "cloud")).toBeNull();
  const oversized = summary.repeat(2);
  expect(summaryRejection(fakeAnswer("remote", oversized), oversized, 2048, 4096, "cloud")).toMatch(/longer/);
});

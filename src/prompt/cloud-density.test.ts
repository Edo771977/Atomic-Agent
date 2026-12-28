import { expect, it } from "vitest";
import { estimateTokens } from "./token-budget.js";
import { buildPrompt } from "./build-prompt.js";
import { createEmptySessionState } from "../session/session-state.js";
import { assistantToolCallTurn, toolResultTurn, userTurn } from "../session/conversation-turn.js";
import { planCompactionChunks } from "../runtime/context-compaction-chunks.js";
import { assertContextCapacity } from "../llm/provider/context-capacity.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";

const cloud = { mode: "cloud", source: "provider", providerId: "remote", modelId: "fixture" } as const;

it.each(["中文", "𠮷", "ひらがな", "カナ", "한글", "عربي", "🙂", "👩‍💻", "🇮🇹", "👍🏽"])("prices %s only in cloud", unit => {
  const text = unit.repeat(100);
  expect(estimateTokens(text, "local")).toBe(Math.ceil(text.length / 3.6));
  expect(estimateTokens(text, "cloud")).toBeGreaterThan(estimateTokens(text, "local"));
});

it("leaves ordinary text and the word floor intact and charges one emoji only once", () => {
  for (const text of ["", "città e perché", "some words", "Пример", "Αθήνα", '{"x":42}', "const x = 1;", "   ", "a ".repeat(1000) + "中"]) {
    expect(estimateTokens(text, "cloud")).toBe(estimateTokens(text, "local"));
  }
  expect(estimateTokens("a".repeat(36000) + "🙂", "cloud")).toBe(10003);
});

it("uses the cloud price for the user, a file result and the compaction source", () => {
  const text = "文".repeat(11000);
  const session = createEmptySessionState({ id: "fixture", workingDir: "/fixture" });
  session.turns = [userTurn(text), assistantToolCallTurn({ tool: "os.fs.read", args: { path: "sub dir/a" } }),
    toolResultTurn({ tool: "os.fs.read", status: "ok", summary: text })];
  const prompt = buildPrompt({ session, toolDescriptors: [], skillCatalog: [], modelMode: cloud, contextWindow: 128000,
    capabilities: { platform: "linux", arch: "x64", workingDir: "/fixture", browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false } });
  expect(prompt.compactionBudget!.activeTokens).toBeGreaterThan(14400);
  expect(prompt.tokens.total).toBe(estimateTokens(prompt.text, "cloud") + prompt.cloudContext!.entries.length * 12 + 32);
  const chunks = planCompactionChunks(text, 1000, "cloud");
  expect(chunks.map(({start,end}) => text.slice(start,end)).join("")).toBe(text);
  for (const {start,end} of chunks) expect((end - start) * 0.93).toBeLessThanOrEqual(1000);
});

it("does not turn a conservative estimate into a new refusal at the boundary", () => {
  const prompt = "打开项目文件并检查数值是否发生了变化。请保留空行和标点符号。\n".repeat(5900);
  const contextBudget = { window: 128000, replyReserve: 16384 };
  expect(estimateTokens(prompt, "cloud")).toBeGreaterThan(111616);
  expect(() => assertContextCapacity(prompt, contextBudget)).not.toThrow();
  expect(() => buildOpenAiChatBody({ prompt, contextBudget, modelMode: cloud }, "fixture", false)).not.toThrow();
  expect(() => assertContextCapacity("x".repeat(500000), contextBudget)).toThrow(/exceeds/);
});

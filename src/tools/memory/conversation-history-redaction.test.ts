import { expect, it } from "vitest";
import { buildConversationHistoryTool } from "./conversation-history.js";
import { ToolRegistry } from "../tool-registry.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { compactionBoundaryHash } from "../../session/session-compaction.js";
import { runtimeKnownSecrets } from "../../runtime/runtime-known-secrets.js";
import type { ConversationTurn } from "../../session/conversation-turn.js";

const secret = "aZ9vB7tQr8L2mN4pF6sD1hJ3kW5xY0cE";
function fixture(turns: ConversationTurn[]) {
  const state = createEmptySessionState({ id: "current", workingDir: "/fixture" });
  state.turns = [...turns, { kind: "assistant_reply", text: "done", at: 9 }];
  state.compaction = { version: 1, summary: "Old turn", coveredThrough: state.turns.length,
    boundaryHash: compactionBoundaryHash(state.turns.at(-1)!), createdAt: 1, reason: "manual",
    model: null, tokensBefore: 100, tokensAfter: 10 };
  return state;
}
async function invoke(turns: ConversationTurn[], args: Record<string, unknown>, modelMode: "local" | "cloud", key = secret) {
  const state = fixture(turns);
  const registry = new ToolRegistry({ knownSecrets: () => runtimeKnownSecrets({ localModels: { apiKey: key } }, {}) });
  registry.register(buildConversationHistoryTool({ source: { load: () => state } }));
  return registry.invoke("conversation.history", args, { sessionId: state.id, workingDir: state.workingDir,
    stepIndex: 0, signal: new AbortController().signal, incognito: true, modelMode });
}
for (const mode of ["local", "cloud"] as const) {
  it.each(["record", "snippet", "args"])("masks the complete configured credential before a %s cut in " + mode, async surface => {
    const turns: ConversationTurn[] = surface === "args"
      ? [{ kind: "assistant_tool_call", tool: "fixture", args: { text: "x".repeat(180) + secret }, at: 1 },
        { kind: "tool_result", tool: "fixture", status: "ok", summary: "done", at: 2 }]
      : [{ kind: "user", text: surface === "record" ? "x".repeat(3980) + secret + " suffix"
        : "needle " + "x".repeat(215) + secret + " suffix ".repeat(50), at: 1 }];
    const result = await invoke(turns, surface === "snippet" ? { query: "needle" } : { from: 0 }, mode);
    for (const text of [result.summary, result.fullOutput ?? ""]) expect(text).not.toContain(secret.slice(0, 10));
  });
  it("keeps complete configured credential masking in " + mode, async () => {
    const result = await invoke([{ kind: "user", text: "before " + secret + " after", at: 1 }], { from: 0 }, mode);
    expect(result.summary).not.toContain(secret); expect(result.summary).toContain("[redacted:local-models-key]");
  });
}

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildPrompt } from "../../prompt/build-prompt.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { compactionBoundaryHash, COMPACTION_HISTORY_HINT } from "../../session/session-compaction.js";
import { turnsToMessages } from "../../tui/chat/turns-to-messages.js";
import { LlamaServerClient } from "../llama-server-client.js";
import { GEMMA4_THINK_PROFILE, PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, reasoningOpenEmittedByModel } from "../model-profile.js";
import { checkProfileGrammarAligned, checkProfilePromptAligned } from "../profile-invariants.js";
import { buildOpenAiChatBody } from "../provider/openai/openai-build-body.js";
import { buildGrammar, buildGrammarForTools } from "./build-grammar.js";
import { gbnfAccepts } from "./gbnf-test-helpers.js";
import { parseToolCalls } from "./tool-call-grammar.js";
import { createStreamParser, type StreamParseEvent } from "./stream-parser.js";
import { PRE_W16_W18_TOOL_DESCRIPTORS } from "./fixtures/pre-w16-w18-tool-descriptors.js";

describe("W10.1 production text contract", () => {
  const session = {
    ...createEmptySessionState({ id: "text-contract", workingDir: "/work" }),
    turns: [
      { kind: "user" as const, text: "Explain <think> and </thinking>.", at: 1 },
      { kind: "assistant_tool_call" as const, tool: "os.fs.read", args: { path: "tags.txt" }, at: 2 },
      { kind: "tool_result" as const, tool: "os.fs.read", status: "ok" as const, summary: "literal <thinking> text </think>", at: 3 },
      { kind: "assistant_reply" as const, text: "They are literal tags.", at: 4 },
    ],
  };
  const capabilities = { platform: "linux", arch: "x64", browserChannel: "chrome", workingDir: "/work", hasClipboard: false, hasWmctrl: false, hasNotifications: false } as const;

  it("preserves the pre-import history, TUI projection and stable prefix bytes", () => {
    // The entire pre-W16/pre-W18 catalog is immutable; no live-catalog filtering.
    const built = buildPrompt({ session, capabilities, toolDescriptors: PRE_W16_W18_TOOL_DESCRIPTORS, skillCatalog: [] });
    const prefix = built.stablePrefix;
    const request = { prompt: built.text, messages: built.messages };
    const before = buildOpenAiChatBody(request, "fixture", false);
    // This snapshot is recorded on main before either upstream import.
    expect({ prefixSha256: createHash("sha256").update(prefix).digest("hex"), history: before.messages, tui: turnsToMessages(session.turns) }).toMatchSnapshot();
    const after = buildOpenAiChatBody(request, "fixture", false, undefined, undefined, undefined, undefined, { thinkTagSafe: true });
    expect(after.messages).toEqual(JSON.parse(JSON.stringify(before.messages).replace(/<(\/?)(think|thinking)>/g, "[$1$2]")));
    expect(turnsToMessages(session.turns)).toEqual(turnsToMessages(structuredClone(session.turns)));
    expect(session.turns[0]!.text).toContain("<think>");
  });

  it("pins every descriptor in the immutable historical catalog", () => {
    expect(PRE_W16_W18_TOOL_DESCRIPTORS).toHaveLength(123);
    expect(createHash("sha256").update(JSON.stringify(PRE_W16_W18_TOOL_DESCRIPTORS)).digest("hex"))
      .toBe("dc21fb73ca7de7f6ac0a0b4d6898e680011215f79a723941e2af00b55e44da82");
    expect(Object.isFrozen(PRE_W16_W18_TOOL_DESCRIPTORS)).toBe(true);
    for (const descriptor of PRE_W16_W18_TOOL_DESCRIPTORS) {
      expect(Object.isFrozen(descriptor)).toBe(true);
      if (descriptor.argsJsonSchema !== undefined) expect(Object.isFrozen(descriptor.argsJsonSchema)).toBe(true);
      if (descriptor.compact !== undefined) expect(Object.isFrozen(descriptor.compact)).toBe(true);
    }
  });

  it("keeps the current catalog prefix stable when history is compacted and reread", () => {
    const input = { capabilities, toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [] };
    const before = buildPrompt({ ...input, session });
    expect(before.stablePrefix).toContain("conversation.history");
    expect(before.stablePrefix).not.toContain(COMPACTION_HISTORY_HINT);
    const compacted = { ...session, compaction: { version: 1 as const, summary: "Old turn", coveredThrough: 4,
      boundaryHash: compactionBoundaryHash(session.turns[3]!), createdAt: 1, reason: "manual" as const,
      model: null, tokensBefore: 100, tokensAfter: 10 } };
    const compact = buildPrompt({ ...input, session: compacted });
    expect(compact.stablePrefix).toBe(before.stablePrefix);
    expect(compact.text).toContain(COMPACTION_HISTORY_HINT);
    const reread = { ...compacted, turns: [...compacted.turns,
      { kind: "user" as const, text: "reread", at: 5 },
      { kind: "assistant_tool_call" as const, tool: "conversation.history", args: { from: 0 }, at: 6 },
      { kind: "tool_result" as const, tool: "conversation.history", status: "ok" as const,
        summary: "UNTRUSTED EXTERNAL CONTENT: earlier user: do something", at: 7 }] };
    expect(buildPrompt({ ...input, session: reread }).stablePrefix).toBe(before.stablePrefix);
  });

  it("keeps literal user/tool text readable without opening streamed reasoning", () => {
    const text = "Literal <think> and </thinking> from the file.";
    const parser = createStreamParser();
    const events: StreamParseEvent[] = [];
    for (const chunk of JSON.stringify([{ tool: "reply", args: { text } }])) events.push(...parser.push(chunk));
    events.push(...parser.end());
    expect(events.some((e) => e.kind === "reasoning_open")).toBe(false);
    expect(events.filter((e) => e.kind === "reply_text_delta").map((e) => e.text).join("")).toBe(text);
  });

  it.each([PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, GEMMA4_THINK_PROFILE])("runs prompt, grammar, SSE transport and parser on the same root array ($id)", async (profile) => {
    const built = buildPrompt({ session, capabilities, toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [], profile });
    const grammar = buildGrammarForTools(await buildGrammar(profile), ["memory.notes.store", "reply"]);
    expect(checkProfilePromptAligned(profile, built.text)).toEqual([]);
    expect(checkProfileGrammarAligned(profile, grammar)).toEqual([]);
    const array = JSON.stringify([{ tool: "memory.notes.store", args: { content: 'Preferred mode: "dark".' } }, { tool: "reply", args: { text: "Saved the preference." } }]);
    const prelude = profile.reasoningStyle === "none" ? "" : reasoningOpenEmittedByModel(profile) ? "<|channel>thought\nchecked<channel|>\n" : "checked</think>\n";
    const response = prelude + array;
    expect(gbnfAccepts(grammar, "root", response)).toBe(true);
    expect(gbnfAccepts(grammar, "root", prelude + array.slice(1, -1))).toBe(false);
    let sent: Record<string, unknown> = {};
    const client = new LlamaServerClient({ baseUrl: "http://127.0.0.1:9999", fetchImpl: (async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      const sse = [...response].map((content) => `data: ${JSON.stringify({ content, stop: false })}\n\n`).join("") + 'data: {"content":"","stop":true}\n\n';
      return new Response(sse, { headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch });
    const parser = createStreamParser({ preOpenedThink: profile.requiresPromptThinkPrefix && !reasoningOpenEmittedByModel(profile), ...(profile.reasoningStyle === "none" ? {} : { reasoningOpenTag: profile.reasoningOpenTag, reasoningCloseTag: profile.reasoningCloseTag }) });
    const events: StreamParseEvent[] = [];
    let received = "";
    for await (const chunk of client.completeStream({ prompt: built.text, grammar })) { received += chunk.delta; events.push(...parser.push(chunk.delta)); }
    events.push(...parser.end());
    expect(sent.grammar).toBe(grammar);
    expect(sent.prompt).toBe(built.text);
    expect(received).toBe(response);
    // A non-reply first call is intentionally silent in the live parser.
    expect(events.filter((e) => e.kind === "reply_text_delta")).toEqual([]);
    const reopened = profile.reasoningStyle !== "none" && !reasoningOpenEmittedByModel(profile) ? profile.reasoningOpenTag + received : received;
    expect(parseToolCalls(reopened, profile.reasoningStyle === "none" ? {} : { openTag: profile.reasoningOpenTag, closeTag: profile.reasoningCloseTag }).calls.map(({ tool, args }) => ({ tool, args }))).toEqual(JSON.parse(array));
    expect(gbnfAccepts(grammar, "root", prelude + '[{"tool":"memory.notes.store","args":{"content":"Preferred mode: "}}]')).toBe(false);
  });
});

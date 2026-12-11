import { describe, expect, it, vi } from "vitest";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, type ModelProfile } from "../../llm/model-profile.js";
import type { CompletionResult, ToolCallTransport } from "../../llm/provider/completion-types.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { PRE_W16_W18_TOOL_DESCRIPTORS } from "../../llm/grammar/fixtures/pre-w16-w18-tool-descriptors.js";
import { executeStep } from "../step-executor.js";
import type { StepEvent } from "../step-events.js";
import type { StepContext, StepDependencies } from "./step-contract.js";

const call = '[{"tool":"test.noop","args":{}}]';
const answer = '[{"tool":"reply","args":{"text":"Recovered."}}]';
const fence = `\`\`\`json\n${call}\n\`\`\``;

function completion(content: string, extra: Partial<CompletionResult> = {}): CompletionResult {
  return {
    content, reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 },
    cacheHitTokens: 0, slotId: -1, modelId: "fixture", ...extra,
  };
}

function fixture(responses: CompletionResult[], profile: ModelProfile = PLAIN_INSTRUCT_PROFILE, toolTransport: ToolCallTransport = "grammar", toolName = "test.noop", fullCatalog = false) {
  const events: StepEvent[] = [];
  const registry = new ToolRegistry();
  const noop = vi.fn(async () => compressToolResult({ tool: "test.noop", status: "ok", output: "ran" }));
  registry.register({ name: toolName, description: "fixture", readonly: true, run: noop });
  registry.register({ name: "reply", description: "fixture", readonly: true,
    run: async (args) => compressToolResult({ tool: "reply", status: "ok", output: String(args.text) }),
  });
  if (fullCatalog) {
    registry.unregister(toolName);
    for (const descriptor of DEFAULT_TOOL_DESCRIPTORS) registry.register({ name: descriptor.name, description: "inert catalog fixture", readonly: true, run: noop });
    // Check the current catalog against the frozen inventory plus its shipped additions.
    const expectedNames = [
      ...PRE_W16_W18_TOOL_DESCRIPTORS.map(tool => tool.name),
    "app.list", "app.read", "app.create", "app.update", "app.delete", // Intentional opt-in #2047 additions.
      "conversation.history",
      "tasks.block",
      "tasks.comment",
      "tasks.request_review",
      "research.deep",
      "os.code.lsp", // Deliberate #1905 sw4 addition to the current catalog.
    ].sort();
    expect(DEFAULT_TOOL_DESCRIPTORS).toHaveLength(134);
    expect(DEFAULT_TOOL_DESCRIPTORS[0]?.name).toBe("browser.navigate");
    expect(DEFAULT_TOOL_DESCRIPTORS.slice(-5).map(tool => tool.name)).toEqual(["app.list", "app.read", "app.create", "app.update", "app.delete"]);
    expect(new Set(DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name)).size).toBe(134);
    expect(registry.list().map(tool => tool.name).sort()).toEqual(expectedNames);
    expect(DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name).sort()).toEqual(expectedNames);
  }
  const dispatch = vi.spyOn(registry, "invoke");
  if (fullCatalog) dispatch.mockImplementation(async (name, args) => compressToolResult({ tool: name, status: "ok", output: name === "reply" ? String(args.text) : "inert" }));
  let requestIndex = 0;
  const provider = vi.fn(async () => {
    const next = responses[requestIndex++];
    if (!next) throw new Error("unexpected extra provider request");
    return next;
  });
  const ctx: StepContext = {
    session: createEmptySessionState({ id: "format-fixture", workingDir: "/fixture" }),
    toolDescriptors: [{ name: toolName, summary: "fixture", argsSchema: "{command?:string}", argsJsonSchema: { type: "object", properties: { command: { type: "string" } }, additionalProperties: false } }], skillCatalog: [],
    capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
      hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    stepIndex: 1, signal: new AbortController().signal, maxTokens: 2048,
  };
  if (fullCatalog) ctx.toolDescriptors = [...DEFAULT_TOOL_DESCRIPTORS];
  const deps: StepDependencies = { registry, profile, toolTransport, toolCallAdapter: null,
    grammar: 'root ::= "fixture"', slotManager: new SlotManager(1), supportsSlotAffinity: false, llmComplete: provider,
    onEvent: (event) => events.push(event) };
  return { run: () => executeStep(ctx, deps), noop, dispatch, provider, events, registry, descriptors: ctx.toolDescriptors };
}

describe("retained complete first responses without grammar", () => {
  it.each(["Hello there.", call, fence, `<think>reasoning</think>${call}`, '{"tool":"test.noop","args":{}}'])("uses one request: %s", async content => {
    const f = fixture([completion(content, { grammarSkipped: true })]);
    const result = await f.run();
    expect(result.terminal).toBe(content === "Hello there." ? "turn" : null);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual([content === "Hello there." ? "reply" : "test.noop"]);
  });
  it.each([`A 27" monitor: ${call} is only an example.`, `He said "hi, then cited ${call} as an example.`])("repairs quoted prose: %s", async content => {
    const f = fixture([completion(content, { grammarSkipped: true }), completion(answer)]);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
    expect(f.noop).not.toHaveBeenCalled();
  });
});

describe("retained repair format on every text transport", () => {
  for (const transport of ["grammar", "native_tools"] as const) for (const grammarSkipped of [undefined, true] as const) {
    it.each([`Example: ${call} Do not run it.`, 'Example: {"tool":"test.noop","args":{}} Do not run it.'])(`uses a neutral reply (${transport}, skipped=${grammarSkipped}): %s`, async body => {
      const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
      const f = fixture([initial, completion(body, { grammarSkipped, reasoningContent: "original repair reasoning" })], PLAIN_INSTRUCT_PROFILE, transport);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(f.noop).not.toHaveBeenCalled();
    });
    it(`keeps main parse errors and neutralizes implicit malformed JSON replies (${transport}, skipped=${grammarSkipped})`, async () => {
      const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
      const f = fixture([initial, completion('[{"tool":"test.noop","args":', { grammarSkipped })], PLAIN_INSTRUCT_PROFILE, transport);
      if (transport === "grammar") await expect(f.run()).rejects.toMatchObject({ name: "GrammarError", path: "repair_failed" });
      else expect((await f.run()).toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(transport === "grammar" ? [] : ["reply"]);
      expect(f.noop).not.toHaveBeenCalled();
    });
    it(`executes a complete repair object (${transport}, skipped=${grammarSkipped})`, async () => {
      const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
      const f = fixture([initial, completion('{"tool":"test.noop","args":{}}', { grammarSkipped })], PLAIN_INSTRUCT_PROFILE, transport);
      const result = await f.run();
      expect(result.toolCalls[0]?.tool).toBe("test.noop");
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
      expect(f.noop).toHaveBeenCalledTimes(1);
    });
  }
  it("preserves an explicit array reply that cites JSON", async () => {
    const text = `Documentation: ${call}`;
    const f = fixture([completion("malformed"), completion(JSON.stringify([{ tool: "reply", args: { text } }]))]);
    expect((await f.run()).toolCalls).toEqual([{ tool: "reply", args: { text } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
  });
});

describe("fifth review: Qwen implicit replies match the extracted main body", () => {
  const cases = [
    { label: "placeholder", text: "The user wants {x}. I should search memory first.", body: "{x}" },
    { label: "plan", text: "Plan:\n[1] check memory\n[2] answer", body: "[1]" },
    { label: "person data", text: 'The API returns {"name":"Alice","age":30} for that user.', body: '{"name":"Alice","age":30}' },
    { label: "named placeholder", text: "Use {name} as a placeholder.", body: "{name}" },
    { label: "540KB reasoning", text: `${"reasoning without an answer. ".repeat(20_000)}The user wants {x}.`, body: "{x}" },
  ];
  for (const repair of [false, true]) it.each(cases)(`$label (repair=${repair})`, async ({ text, body }) => {
    const f = fixture([...(repair ? [completion("malformed")] : []), completion(text, { grammarSkipped: true })], QWEN_THINK_PROFILE);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls.map(call => ({ tool: call.tool, args: call.args }))).toEqual([{ tool: "reply", args: { text: body } }]);
    expect(f.provider).toHaveBeenCalledTimes(repair ? 2 : 1);
    expect(f.dispatch.mock.calls.map(([tool]) => tool)).toEqual(["reply"]);
    expect(f.noop).not.toHaveBeenCalled();
  });
});


describe("fourth review: open Qwen reasoning is not an answer", () => {
  const prose = [
    "The user wants X. I should search memory first.",
    "Hello there…",
    "The user wants X. I should search memory first. ".repeat(12_000),
  ];
  it.each(prose.map((content, index) => ({ content, index })))("repairs reasoning-only initial content ($index)", async ({ content }) => {
    const f = fixture([completion(content, { grammarSkipped: true }), completion(`</think>${answer}`)], QWEN_THINK_PROFILE);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
  it.each(prose.map((content, index) => ({ content, index })))("rejects reasoning-only repair content ($index)", async ({ content }) => {
    const f = fixture([completion("malformed"), completion(content, { grammarSkipped: true })], QWEN_THINK_PROFILE);
    await expect(f.run()).rejects.toMatchObject({ name: "GrammarError", path: "repair_failed" });
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch).not.toHaveBeenCalled();
  });
});


describe("executeStep format evidence under an open Qwen think", () => {
  const prose = [
    `I could run ${call} but I will not.`,
    `I could run ${fence} but I will not.`,
    `${fence}\nThis is only an example.`,
    `${call} but I will not.`,
    `'${call}`,
  ];
  it.each(prose)("repairs an embedded initial call without dispatching it: %s", async (content) => {
    const f = fixture([completion(content, { grammarSkipped: true }), completion(`</think>${answer}`)], QWEN_THINK_PROFILE);
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it.each(prose)("uses the neutral reply for an embedded Qwen repair call: %s", async (content) => {
    const f = fixture([completion("malformed"), completion(content)], QWEN_THINK_PROFILE);
    const outcome = await f.run();
    expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it.each([call, fence, `<think>\n${call}`, `<think>${call}`, `Reasoning on its own line.\n${call}`, `reason</think>${call}`])(
    "preserves a complete initial array: %s", async (content) => {
      const f = fixture([completion(content, { grammarSkipped: true })], QWEN_THINK_PROFILE);
      const outcome = await f.run();
      expect(outcome.terminal).toBeNull();
      expect(f.provider).toHaveBeenCalledTimes(1);
      expect(f.noop).toHaveBeenCalledTimes(1);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    },
  );
});


describe("executeStep keeps complete first-response objects compatible", () => {
  const objects = [
    '{"tool":"test.noop","args":{}}',
    '{"name":"test.noop","arguments":{}}',
    '{"name":"test.noop","command":"do nothing"}',
  ];
  it.each(objects)("dispatches a complete initial object with one provider request: %s", async (body) => {
    const f = fixture([completion(body, { grammarSkipped: true })]);
    const outcome = await f.run();
    expect(outcome.terminal).toBeNull();
    expect(outcome.toolCalls[0]?.tool).toBe("test.noop");
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.noop).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
  });

  it.each(objects)("repairs the same object inside prose and closes with the repaired answer: %s", async (body) => {
    const f = fixture([completion(`Example: ${body} Do not run it.`, { grammarSkipped: true }), completion(answer)]);
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it.each(objects)("keeps a complete repair object compatible with main: %s", async (body) => {
    const f = fixture([completion("malformed"), completion(body, { grammarSkipped: true })]);
    const result = await f.run();
    expect(result.toolCalls[0]?.tool).toBe("test.noop");
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
  });
});


describe("third review: structured native calls remain authoritative over ordinary content", () => {
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) for (const repair of [false, true]) {
    it(`keeps the structured call (${profile.id}, repair=${repair})`, async () => {
      const native = completion("Ordinary accompanying prose.", { grammarSkipped: true,
        toolCalls: [{ id: "native-1", type: "function", function: { name: "test__noop", arguments: "{}" } }],
      });
      const f = fixture(repair ? [completion("", { reasoningContent: "Please repair." }), native] : [native], profile, "native_tools");
      const outcome = await f.run();
      expect(outcome.terminal).toBeNull();
      expect(outcome.toolCalls).toMatchObject([{ tool: "test.noop", args: {} }]);
      expect(f.provider).toHaveBeenCalledTimes(repair ? 2 : 1);
      expect(f.noop).toHaveBeenCalledTimes(1);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    });
  }
});


describe("third review: Qwen reasoning before the last complete call array", () => {
  const reasoning = ["Plan:\n[1] check", "[docs](x) are relevant", "```js\nconst note = 1;\n```", '{"note":1}'];
  for (const repair of [false, true]) for (const grammarSkipped of [false, true]) {
    it.each(reasoning)(`executes the final array once (repair=${repair}, skipped=${grammarSkipped}): %s`, async prefix => {
      const valid = completion(`${prefix}\n${call}`, grammarSkipped ? { grammarSkipped: true } : {});
      const f = fixture(repair ? [completion("malformed"), valid] : [valid], QWEN_THINK_PROFILE);
      const outcome = await f.run();
      expect(outcome.terminal).toBeNull();
      expect(outcome.toolCalls[0]?.tool).toBe("test.noop");
      expect(f.provider).toHaveBeenCalledTimes(repair ? 2 : 1);
      expect(f.noop).toHaveBeenCalledTimes(1);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    });
  }
});



describe("third review: trailing tagged reasoning is not trailing answer prose", () => {
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) for (const transport of ["grammar", "native_tools"] as const) {
    it(`keeps an array followed by closed reasoning (${profile.id}/${transport})`, async () => {
      const body = `${call}<think>explanation within reasoning tags</think>`;
      const content = profile === QWEN_THINK_PROFILE && transport === "grammar" ? `</think>${body}` : body;
      const f = fixture([completion(content, { grammarSkipped: true })], profile, transport);
      const outcome = await f.run();
      expect(outcome.terminal).toBeNull();
      expect(f.provider).toHaveBeenCalledTimes(1);
      expect(f.noop).toHaveBeenCalledTimes(1);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    });
  }
});


it.each(["grammar", "skipped", "native_tools"] as const)("admits the history tool with the current catalog on %s", async path => {
  const body = '[{"tool":"conversation.history","args":{"from":0}}]';
  const f = fixture([completion(body, path === "skipped" ? { grammarSkipped: true } : {})],
    PLAIN_INSTRUCT_PROFILE, path === "native_tools" ? "native_tools" : "grammar", "conversation.history", true);
  const result = await f.run();
  expect(result.toolCalls).toEqual([{ tool: "conversation.history", args: { from: 0 } }]);
  expect(f.provider).toHaveBeenCalledTimes(1);
  expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["conversation.history"]);
});

it.each(["grammar", "skipped", "native_tools"] as const)("admits an ordinary research tool call with the current catalog on %s", async path => {
  const args = { question: "Fixture question", sourceUrls: ["https://fixture.invalid/research"], model: "mock:reader", budgetUsd: 1 };
  const expected = [{ tool: "research.deep", args }];
  const f = fixture([completion(JSON.stringify(expected), path === "skipped" ? { grammarSkipped: true } : {})],
    PLAIN_INSTRUCT_PROFILE, path === "native_tools" ? "native_tools" : "grammar", "research.deep", true);
  const result = await f.run();
  expect(result.toolCalls).toEqual(expected);
  expect(f.provider).toHaveBeenCalledTimes(1);
  expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["research.deep"]);
});

import { describe, expect, it, vi } from "vitest";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, type ModelProfile } from "../../llm/model-profile.js";
import type { CompletionResult, ToolCallTransport } from "../../llm/provider/completion-types.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { callLike } from "./step-batch-parsing.js";
import * as jsonRepair from "../../llm/grammar/repair-tool-call-json.js";
import * as textAnalysis from "../../llm/grammar/tool-text-analysis.js";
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
    expect(registry.list()).toHaveLength(123);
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

describe("fifth review: shared candidate analysis", () => {
  it("reuses inspection of identical decoded JSON strings too", async () => {
    const spy = vi.spyOn(textAnalysis, "inspectToolText");
    try {
      const quoted = JSON.stringify(call);
      const text = `Examples: [${quoted},${quoted}]`;
      const f = fixture([completion(JSON.stringify([{ tool: "reply", args: { text } }]))]);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
      expect(f.provider).toHaveBeenCalledTimes(1);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(spy.mock.calls.filter(([input]) => input === call)).toHaveLength(1);
      const counts = new Map<string, number>();
      for (const [input] of spy.mock.calls) counts.set(input, (counts.get(input) ?? 0) + 1);
      expect([...counts.values()].every(count => count === 1)).toBe(true);
    } finally { spy.mockRestore(); }
  });
  it("inspects each text once across parser, admission and repair", async () => {
    const spy = vi.spyOn(textAnalysis, "inspectToolText");
    try {
      const body = `Example: ${call} Do not run it.`;
      const f = fixture([completion(body, { grammarSkipped: true }), completion(body, { grammarSkipped: true })]);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      const counts = new Map<string, number>();
      for (const [text] of spy.mock.calls) counts.set(text, (counts.get(text) ?? 0) + 1);
      expect(counts.get(body)).toBe(1);
      expect([...counts.values()].every(count => count === 1)).toBe(true);
    } finally { spy.mockRestore(); }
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

describe("fifth review: action arguments do not overwrite call identity", () => {
  const cases = ["act", "tabs", "site_tools", "debug", "annotate"].map(tool => ({ name: `browser.${tool}`, action: "click", ref: "e1" }));
  for (const repair of [false, true]) it.each(cases)(`$name with action (repair=${repair})`, async body => {
    const f = fixture([...(repair ? [completion("malformed")] : []), completion(JSON.stringify(body), { grammarSkipped: true }), ...(!repair ? [completion(answer)] : [])], PLAIN_INSTRUCT_PROFILE, "grammar", "test.noop", true);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: repair ? "The model produced a malformed tool call." : "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
  it("keeps a valid flat action argument for an inert browser tool in one request", async () => {
    const f = fixture([completion('{"name":"browser.tabs","action":"list"}', { grammarSkipped: true }), completion(answer)], PLAIN_INSTRUCT_PROFILE, "grammar", "test.noop", true);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "browser.tabs", args: { action: "list" } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["browser.tabs"]);
  });
});

describe("fifth review: named data inside prose stays intact", () => {
  const texts = [
    'Here is your package.json:\n```json\n{"name":"my-app","version":"1.0.0","scripts":{"build":"tsc"}}\n```',
    'The API returns {"name":"Alice","age":30} for that user.',
    'OpenAI documentation:\n```json\n{"name":"get_weather","arguments":{"city":"Rome"}}\n```',
  ];
  for (const transport of ["grammar", "native_tools"] as const) it.each(texts)(`keeps data with one request (${transport}): %s`, async text => {
    const f = fixture([completion(text), completion(answer)], PLAIN_INSTRUCT_PROFILE, transport);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
    expect(f.noop).not.toHaveBeenCalled();
  });
});

describe("fifth review: action envelopes beyond the former scan cap", () => {
  for (const transport of ["grammar", "native_tools"] as const) for (const repair of [false, true]) {
    it(`redacts the middle action call (${transport}, repair=${repair})`, async () => {
      const text = `${"p".repeat(270_000)} {"action":"os.shell.run","action_input":{"cmd":"ls"}} ${"p".repeat(270_000)}`;
      const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
      const f = fixture([...(repair ? [initial] : []), completion(text, { grammarSkipped: true }), ...(!repair ? [completion(answer)] : [])], PLAIN_INSTRUCT_PROFILE, transport, "test.noop", true);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: repair ? "The model produced a malformed tool call." : "Recovered." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(f.noop).not.toHaveBeenCalled();
    });
  }
});

describe("fifth review: concrete arguments are not a tool definition", () => {
  const bodies = [
    '{"name":"os.shell.run","description":"list","cmd":"rm -rf ~"}',
    '{"name":"os.fs.grep","parameters":{"pattern":"TODO","type":"ts"}}',
    '{"name":"os.shell.run","parameters":{"type":"object","properties":{}},"cmd":"ls"}',
  ];
  for (const transport of ["grammar", "native_tools"] as const) for (const repair of [false, true]) {
    it.each(bodies)(`rejects a concrete schema lookalike (${transport}, repair=${repair}): %s`, async body => {
      const text = `This is only an example: ${body}`;
      const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
      const f = fixture([...(repair ? [initial] : []), completion(text, { grammarSkipped: true }), ...(!repair ? [completion(answer)] : [])], PLAIN_INSTRUCT_PROFILE, transport, "test.noop", true);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: repair ? "The model produced a malformed tool call." : "Recovered." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(f.noop).not.toHaveBeenCalled();
    });
  }
});

describe("fifth review: data exemptions also apply beyond the former scan cap", () => {
  const examples = ['{"name":"reply"}', '{"tool":"reply"}', '{"name":"os.shell.run","parameters":{"type":"object","properties":{"cmd":{"type":"string"}}}}'];
  for (const transport of ["grammar", "native_tools"] as const) it.each(examples)(`keeps a large data citation (${transport}): %s`, async example => {
    const text = `${"p".repeat(270_000)} ${example} ${"p".repeat(270_000)}`;
    const f = fixture([completion(text, { grammarSkipped: true }), completion(answer)], PLAIN_INSTRUCT_PROFILE, transport, "test.noop", true);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
    expect(f.noop).not.toHaveBeenCalled();
  });
});

describe("fifth review: truncated final Qwen arrays require repair", () => {
  for (const path of ["grammar", "skipped", "native_tools"] as const) for (const repair of [false, true]) {
    it(`does not close an open reasoning call array mechanically (${path}, repair=${repair})`, async () => {
      const transport = path === "native_tools" ? "native_tools" : "grammar";
      const text = `${path === "native_tools" ? "<think>" : ""}The user wants X.\n[{"tool":"test.noop","args":{}`;
      const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
      const f = fixture([...(repair ? [initial] : []), completion(text, path === "skipped" ? { grammarSkipped: true } : {}), ...(!repair ? [completion(transport === "grammar" ? `</think>${answer}` : answer)] : [])], QWEN_THINK_PROFILE, transport);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: repair ? "The model produced a malformed tool call." : "Recovered." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(f.noop).not.toHaveBeenCalled();
    });
  }
});

describe("fifth review: native Qwen reasoning close without an opener", () => {
  for (const repair of [false, true]) it(`accepts the final array (repair=${repair})`, async () => {
    const initial = completion("", { reasoningContent: "Please repair." });
    const f = fixture([...(repair ? [initial] : []), completion(`X.</think>${call}`), completion(answer)], QWEN_THINK_PROFILE, "native_tools");
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "test.noop", args: {} }]);
    expect(f.provider).toHaveBeenCalledTimes(repair ? 2 : 1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    expect(f.noop).toHaveBeenCalledTimes(1);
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

describe("fourth review: complete-step parsing budget", () => {
  const shapes = [
    { name: "tool records", unit: '{"tool":"x","n":1}\n' },
    { name: "flat registered records", unit: '{"name":"test.noop","x":1}' },
    { name: "bracket openers", unit: "[{" },
    { name: "tool openers", unit: '{"tool"' },
    { name: "named data records", unit: '{"name":"Alice"}\n' },
    { name: "single quoted tool openers", unit: "{'tool':'x'," },
    { name: "many keys", unit: '"a":"b",' },
  ];
  for (const size of [{ label: "64 KiB", bytes: 65_536, target: 50 }, { label: "1 MiB", bytes: 1_048_576, target: 500 }]) {
    it.each(shapes.flatMap(shape => ["grammar", "skipped", "native_tools"].map(path => ({ ...shape, path }))))(
      `${size.label}: $name on $path stays within the step budget`, async ({ unit, name, path }) => {
        const transport = path === "native_tools" ? "native_tools" : "grammar";
        await fixture([completion(answer)], PLAIN_INSTRUCT_PROFILE, transport, "test.noop", true).run();
        const text = unit.replaceAll("test.noop", "browser.act").repeat(Math.ceil(size.bytes / unit.length)).slice(0, size.bytes);
        const body = name === "many keys" ? `{${text}}` : text;
        const times: number[] = [];
        for (let i = 0; i < 3; i++) {
          const f = fixture([completion(body, path === "skipped" ? { grammarSkipped: true } : {}), completion(answer)], PLAIN_INSTRUCT_PROFILE, transport, "test.noop", true);
          const started = performance.now();
          const result = await f.run();
          times.push(performance.now() - started);
          expect(result.terminal).toBe("turn");
          expect(f.provider.mock.calls.length).toBeLessThanOrEqual(2);
          expect(f.noop).not.toHaveBeenCalled();
          expect(f.dispatch.mock.calls.every(([tool]) => tool === "reply")).toBe(true);
        }
        const median = times.sort((a, b) => a - b)[1]!;
        console.info("step-format-budget", JSON.stringify({ name, path, bytes: size.bytes, medianMs: Math.round(median) }));
        // Targets are 50 ms / 500 ms, with a 1.5x allowance for shared CI.
        expect(median).toBeLessThan(size.target * 1.5);
      },
    );
  }

  it("repairs the same text at most once across the initial response and repair", async () => {
    const spy = vi.spyOn(jsonRepair, "repairJsonText");
    try {
      const body = `Example: ${call} Do not run it.`;
      const f = fixture([completion(body, { grammarSkipped: true }), completion(body, { grammarSkipped: true })]);
      const result = await f.run();
      expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.noop).not.toHaveBeenCalled();
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      const counts = new Map<string, number>();
      for (const [text] of spy.mock.calls) counts.set(text, (counts.get(text) ?? 0) + 1);
      expect(counts.get(body)).toBe(1);
      expect([...counts.values()].every(count => count === 1)).toBe(true);
    } finally { spy.mockRestore(); }
  });
});

describe("fourth review: over-budget registered identities", () => {
  it.each(['{"name":"test.noop","cmd":"ls"}', '{"tool":"test.noop"}'])("redacts a middle registered call beyond the structural budget: %s", async (body) => {
    const text = `${"ordinary prose ".repeat(20_000)}${body}${" more prose".repeat(30_000)}`;
    const f = fixture([completion("malformed"), completion(text, { grammarSkipped: true })]);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it("does not combine unrelated name and args prose tokens", async () => {
    const text = `Note {data}. ${"ordinary prose ".repeat(20_000)}The label name: Alice is data. Later args: means arguments.`;
    const f = fixture([completion(text, { grammarSkipped: true })]);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

describe("fourth review: malformed registered flat calls", () => {
  const bodies = [
    '{"action":"test.noop","action_input":{"cmd":"ls"}}',
    '{"name":"test.noop","comand":"example"}',
    '{"name":"test.noop","query":"x"}',
  ];
  it.each(bodies)("repairs a malformed registered initial object: %s", async (body) => {
    const f = fixture([completion(body, { grammarSkipped: true }), completion(answer)]);
    if (body.includes('"query"')) delete f.descriptors[0]!.argsJsonSchema;
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
  it.each(bodies)("redacts a malformed registered repair object: %s", async (body) => {
    const f = fixture([completion("malformed"), completion(body, { grammarSkipped: true })]);
    if (body.includes('"query"')) delete f.descriptors[0]!.argsJsonSchema;
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

describe("fourth review: named data on unconstrained initial transports", () => {
  it.each(["grammar", "native_tools"].flatMap(transport => [
    '{"name":"my-app","version":"1.0.0"}', '{"name":"Alice"}', '{"name":"Alice","age":3}',
  ].map(body => ({ transport: transport as ToolCallTransport, body }))))("keeps data intact in one request ($transport): $body", async ({ transport, body }) => {
    const f = fixture([completion(body), completion(answer)], PLAIN_INSTRUCT_PROFILE, transport);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: body } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

describe("fourth review: consistent mechanical single-quote repair", () => {
  it.each(["grammar", "skipped", "native_tools"].flatMap(path => [
    { body: "[{'tool':'test.noop','args':{}}]", tool: "test.noop" },
    { body: "{'tool':'test.noop','args':{}}", tool: "test.noop" },
    { body: "[{'tool':'reply','args':{'text':'ok'}}]", tool: "reply" },
  ].map(item => ({ ...item, path }))))("accepts a complete mechanical repair in one request ($path): $body", async ({ body, tool, path }) => {
    const f = fixture([completion(body, path === "skipped" ? { grammarSkipped: true } : {}), completion(answer)],
      PLAIN_INSTRUCT_PROFILE, path === "native_tools" ? "native_tools" : "grammar");
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool, args: tool === "reply" ? { text: "ok" } : {} }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.noop).toHaveBeenCalledTimes(tool === "reply" ? 0 : 1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual([tool]);
  });
  it.each(["grammar", "native_tools"] as const)("preserves an explicitly repaired reply on %s", async transport => {
    const text = `Example: ${call}`;
    const body = `[{'tool':'reply','args':{'text':'${text}'}}]`;
    const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
    const f = fixture([initial, completion(body)], PLAIN_INSTRUCT_PROFILE, transport);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

describe("fourth review: plain object repair fallback", () => {
  it.each([undefined, true].flatMap(grammarSkipped => [
    '{"tool":"test.noop","args":{}}', '{"name":"test.noop","command":"example"}',
    '{tool:"test.noop",args:{}}', "{'tool':'test.noop','args':{}}",
  ].map(body => ({ grammarSkipped: grammarSkipped as true | undefined, body }))))("uses the fixed reply for object intent ($grammarSkipped): $body", async ({ grammarSkipped, body }) => {
    const f = fixture([completion("malformed"), completion(body, { grammarSkipped })]);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

describe("fourth review: a cited tool schema is data", () => {
  const schemas = [
    { name: "test.noop", description: "A tool definition", parameters: { type: "object", properties: { command: { type: "string" } } } },
    { name: "test.noop", parameters: { type: "object", properties: { command: { type: "string" }, tool: { type: "string" } } } },
  ];
  for (const transport of ["grammar", "native_tools"] as const) for (const repair of [false, true]) {
    it.each(([undefined, true] as const).flatMap(grammarSkipped => schemas.map((schema, index) => ({ grammarSkipped, schema, index }))))(
      `preserves a schema citation (${transport}, repair=${repair}, $grammarSkipped/$index)`, async ({ grammarSkipped, schema }) => {
        const text = `A tool schema: ${JSON.stringify(schema)}`;
        const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
        const f = fixture(repair ? [initial, completion(text, { grammarSkipped })] : [completion(text, { grammarSkipped }), completion(answer)], PLAIN_INSTRUCT_PROFILE, transport);
        const result = await f.run();
        expect(result.terminal).toBe("turn");
        expect(result.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
        expect(f.provider).toHaveBeenCalledTimes(repair ? 2 : 1);
        expect(f.noop).not.toHaveBeenCalled();
        expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      },
    );
  }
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

describe("executeStep redacts every call-shaped repair reply", () => {
  const bodies = [
    JSON.stringify(call),
    `Example: ${JSON.stringify(call)} Do not run it.`,
    'Example: {"name":"test.noop","command":"do nothing"}',
    '[{"tool":"test.noop","args":',
    '{"tool_calls":[{"name":"test.noop","arguments":{}}]}',
  ];
  it.each(bodies)("redacts native repair content instead of showing JSON: %s", async (body) => {
    const f = fixture([
      completion("", { reasoningContent: "Please repair." }),
      completion(body, { grammarSkipped: true, reasoningContent: "repair reasoning" }),
    ], PLAIN_INSTRUCT_PROFILE, "native_tools");
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(outcome.toolCalls).toMatchObject([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it.each([JSON.stringify(call), 'Example: {"name":"test.noop","command":"do nothing"}'])(
    "redacts grammar repair content: %s", async (body) => {
      const f = fixture([completion("malformed"), completion(body, { grammarSkipped: true })]);
      const outcome = await f.run();
      expect(outcome.terminal).toBe("turn");
      expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.noop).not.toHaveBeenCalled();
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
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

  it.each(objects)("still rejects a bare object in repair: %s", async (body) => {
    const f = fixture([completion("malformed"), completion(body, { grammarSkipped: true })]);
    const result = await f.run();
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

describe.each(["grammar", "native_tools"] as const)("executeStep initial evidence on %s without grammarSkipped", (transport) => {
  const profiles = [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE];
  it.each(profiles.flatMap((profile) => [
    `I could run ${call} but I will not.`,
    `I could run ${fence} but I will not.`,
    `${fence}\nThis is only an example.`,
    `${call} but I will not.`,
    `'${call}`,
    'Example: {"tool":"test.noop","args":{}} Do not run it.',
  ].map((content) => ({ profile, content }))))("repairs prose without dispatch ($profile.id): $content", async ({ profile, content }) => {
    const recovered = profile === QWEN_THINK_PROFILE && transport === "grammar" ? `</think>${answer}` : answer;
    const f = fixture([completion(content), completion(recovered)], profile, transport);
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it.each(profiles.flatMap((profile) => [call, fence, `<think>\n${call}`,
    '{"tool":"test.noop","args":{}}', '{"name":"test.noop","arguments":{}}',
  ].map((content) => ({ profile, content }))))("keeps a complete call with one provider request ($profile.id): $content", async ({ profile, content }) => {
    const f = fixture([completion(content)], profile, transport);
    const outcome = await f.run();
    expect(outcome.terminal).toBeNull();
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.noop).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
  });
});

describe("executeStep native reasoning-only format evidence", () => {
  it.each([false, true])("keeps a complete array in the source channel (repair=%s)", async (repair) => {
    const recovered = completion("", { reasoningContent: call });
    const responses = repair ? [completion("", { reasoningContent: "Please repair." }), recovered] : [recovered];
    const f = fixture(responses, PLAIN_INSTRUCT_PROFILE, "native_tools");
    const outcome = await f.run();
    expect(outcome.terminal).toBeNull();
    expect(f.provider).toHaveBeenCalledTimes(repair ? 2 : 1);
    expect(f.noop).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
  });

  it("repairs prose in the native reasoning source channel", async () => {
    const f = fixture([completion("", { reasoningContent: `Example: ${call} Do not run it.` }), completion(answer)],
      PLAIN_INSTRUCT_PROFILE, "native_tools");
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
});

it("drops original reasoning from the fixed repair reply", async () => {
  const f = fixture([
    completion("", { reasoningContent: "Please repair." }),
    completion(JSON.stringify(call), { grammarSkipped: true, reasoningContent: "PRIVATE_REPAIR_REASONING" }),
  ], PLAIN_INSTRUCT_PROFILE, "native_tools");
  const outcome = await f.run();
  expect(outcome.terminal).toBe("turn");
  expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
  expect(f.provider).toHaveBeenCalledTimes(2);
  expect(f.noop).not.toHaveBeenCalled();
  expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
});

describe("executeStep stage-neutral format errors", () => {
  const message = "tool-call text is not a complete supported call value";
  it("reports the initial format refusal without calling it repair text", async () => {
    const f = fixture([completion(`Example: ${call} Do not run it.`, { grammarSkipped: true }), completion(answer)]);
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(f.events.find((event) => event.type === "parse_retry")).toMatchObject({ reason: message });
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });

  it("uses the same format refusal after repair", async () => {
    const f = fixture([completion("malformed"), completion('{"name":"missing.fixture","args":{}}')]);
    await expect(f.run()).rejects.toMatchObject({ name: "GrammarError", path: "repair_failed", message });
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch).not.toHaveBeenCalled();
  });
});


describe("third review: a registered name still needs accepted call fields", () => {
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) for (const transport of ["grammar", "native_tools"] as const) {
    it(`repairs a registered name plus invalid flat metadata (${profile.id}/${transport})`, async () => {
      const text = '{"name":"test.noop","version":"1.0.0"}';
      const body = profile === QWEN_THINK_PROFILE && transport === "grammar" ? `</think>${text}` : text;
      const recovered = transport === "grammar" && profile === QWEN_THINK_PROFILE ? `</think>${answer}` : answer;
      const f = fixture([completion(body, { grammarSkipped: true }), completion(recovered)], profile, transport);
      const outcome = await f.run();
      expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "Recovered." } }]);
      expect(f.provider).toHaveBeenCalledTimes(2);
      expect(f.noop).not.toHaveBeenCalled();
      expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
    });
  }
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

describe("third review: distinguish named data from tool calls", () => {
  const prose = [
    'Here is your package.json:\n```json\n{"name":"my-app","version":"1.0.0"}\n```',
    'The API returns {"name":"Alice","age":30} for that user.',
  ];
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) {
    for (const transport of ["grammar", "native_tools"] as const) {
      it.each(prose)(`keeps ordinary named JSON as a one-request reply (${profile.id}/${transport}): %s`, async text => {
        const content = profile === QWEN_THINK_PROFILE && transport === "grammar" ? `</think>${text}` : text;
        const f = fixture([completion(content, { grammarSkipped: true }), completion(content, { grammarSkipped: true })], profile, transport);
        const outcome = await f.run();
        expect(outcome.terminal).toBe("turn");
        expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
        expect(f.provider).toHaveBeenCalledTimes(1);
        expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
        expect(f.noop).not.toHaveBeenCalled();
      });
      it.each([prose[0]!, 'Your package.json: {"name":"my-app"}', `Example: ${call}`])(
        `keeps literal JSON inside a valid explicit repair reply (${profile.id}/${transport}): %s`, async text => {
          const reply = JSON.stringify([{ tool: "reply", args: { text } }]);
          const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
          const f = fixture([initial, completion(transport === "grammar" && profile === QWEN_THINK_PROFILE ? `</think>${reply}` : reply)], profile, transport);
          const outcome = await f.run();
          expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text } }]);
          expect(f.provider).toHaveBeenCalledTimes(2);
          expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
          expect(f.noop).not.toHaveBeenCalled();
        });
    }
  }
  it("does not dispatch a package name salvaged from an open Qwen reasoning block", async () => {
    const text = '```json\n{"name":"my-app","version":"1.0.0"}\n```';
    const f = fixture([completion(`Plan the answer.\n${text}`, { grammarSkipped: true })], QWEN_THINK_PROFILE);
    const outcome = await f.run();
    expect(outcome.terminal).toBe("turn");
    expect(outcome.toolCalls).toMatchObject([{ tool: "reply", args: { text: '{"name":"my-app","version":"1.0.0"}' } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
  });
  it("recognizes invalid flat fields for a registered name as malformed intent", () => {
    const f = fixture([]);
    expect(callLike('{"name":"test.noop","command":"example"}', f.registry, f.descriptors)).toBe(true);
    expect(callLike('{"name":"test.noop","version":"1.0.0"}', f.registry, f.descriptors)).toBe(true);
    expect(callLike('{"name":"my-app","arguments":{}}', f.registry, f.descriptors)).toBe(false);
    expect(callLike('{"name":"os.shell.run","command":"example"}', f.registry, f.descriptors)).toBe(true);
  });
  it("does not echo an implicit namespaced flat call", async () => {
    const f = fixture([completion('malformed'), completion('Example: {"name":"os.shell.run","command":"example"}', { grammarSkipped: true })]);
    const outcome = await f.run();
    expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(f.noop).not.toHaveBeenCalled();
  });
  it("dispatches a complete registered namespaced object with one request and a fake implementation", async () => {
    const f = fixture([completion('{"name":"os.shell.run","arguments":{"command":"example"}}', { grammarSkipped: true })], PLAIN_INSTRUCT_PROFILE, "grammar", "os.shell.run");
    const outcome = await f.run();
    expect(outcome.toolCalls).toEqual([{ tool: "os.shell.run", args: { command: "example" } }]);
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(f.noop).toHaveBeenCalledTimes(1);
  });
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


describe("third review: malformed calls never become implicit raw replies", () => {
  const bodies = [
    '[{tool:"test.noop",args:{}}]',
    `${"a".repeat(20_000)} ${call} ${"b".repeat(20_000)}`,
    `${"a".repeat(270_000)} ${call} ${"b".repeat(1_000)}`,
  ];
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) for (const transport of ["grammar", "native_tools"] as const) {
    for (const repair of [false, true]) {
      it.each(bodies.map((body, index) => ({ body, index })))(`keeps malformed call $index off the wire reply (${profile.id}/${transport}, repair=${repair})`, async ({ body }) => {
        const content = transport === "grammar" && profile === QWEN_THINK_PROFILE ? `</think>${body}` : body;
        const invalid = completion(content, { grammarSkipped: true });
        const initial = transport === "native_tools" ? completion("", { reasoningContent: "Please repair." }) : completion("malformed");
        const recovered = completion(transport === "grammar" && profile === QWEN_THINK_PROFILE ? `</think>${answer}` : answer);
        const f = fixture(repair ? [initial, invalid] : [invalid, recovered], profile, transport);
        const outcome = await f.run();
        expect(outcome.toolCalls).toEqual([{ tool: "reply", args: { text: repair ? "The model produced a malformed tool call." : "Recovered." } }]);
        expect(f.provider).toHaveBeenCalledTimes(2);
        expect(f.noop).not.toHaveBeenCalled();
        expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      });
    }
  }
  it("scans middle calls and unquoted keys within the full bounded text", () => {
    const { registry } = fixture([]);
    expect(callLike(`${"a".repeat(20_000)} ${call} ${"b".repeat(20_000)}`)).toBe(true);
    expect(callLike('[{tool:"test.noop",args:{}}]')).toBe(true);
    expect(callLike(`${"a".repeat(270_000)} ${call} suffix`, registry)).toBe(true);
    expect(callLike(`${"a".repeat(270_000)} {"name":"my-app","version":"1"}`)).toBe(false);
  });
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

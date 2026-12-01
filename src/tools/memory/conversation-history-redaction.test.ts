import { expect, it } from "vitest";
import { getConfig } from "../../config/index.js";
import { buildConversationHistoryTool } from "./conversation-history.js";
import { isWrappedUntrusted } from "../untrusted-text.js";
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
  const localModels = { ...getConfig().localModels, apiKey: key };
  const registry = new ToolRegistry({ knownSecrets: () => runtimeKnownSecrets({ localModels }, {}) });
  registry.register(buildConversationHistoryTool({ source: { load: () => state } }));
  return registry.invoke("conversation.history", args, { sessionId: state.id, workingDir: state.workingDir,
    // A caller-supplied identity function cannot disable the registry-owned masker.
    maskToolOutput: text => text,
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

for (const mode of ["local", "cloud"] as const) {
  it.each(["mask expansion", "marker expansion"])("caps the actual framed %s window in " + mode, async expansion => {
    const key = "Q9tW2zR7";
    const text = expansion === "mask expansion" ? (key + " ").repeat(390) : "<|im_start|>".repeat(300);
    const turns: ConversationTurn[] = Array.from({ length: 4 }, (_, at) => ({ kind: "user", text, at }));
    const result = await invoke(turns, { from: 0, count: 40 }, mode, key);
    for (const output of [result.summary, result.fullOutput ?? result.summary]) {
      expect(Buffer.byteLength(output)).toBeLessThanOrEqual(16_000);
      expect(output.length).toBeLessThanOrEqual(16_000);
      expect(output).toMatch(/\n<<<END UNTRUSTED EXTERNAL CONTENT [a-f0-9]{16}>>>$/);
      expect(output).not.toContain(key); expect(output).not.toContain("<|im_start|>");
    }
    expect(Buffer.byteLength(JSON.stringify(result.details))).toBeLessThan(2048);
  });
}


for (const mode of ["local", "cloud"] as const) {
  it("does not trust a persisted status outside its closed enum in " + mode, async () => {
    // SessionStore normalization retains array entries; imported/corrupt data can violate TS unions.
    const turn = JSON.parse(JSON.stringify({ kind: "tool_result", tool: "fixture",
      status: "x".repeat(3960) + secret + " suffix", summary: "done", at: 1 })) as ConversationTurn;
    const result = await invoke([turn], { from: 0 }, mode);
    expect(result.summary).not.toContain(secret.slice(0, 10));
    expect(result.fullOutput ?? "").not.toContain(secret.slice(0, 10));
    expect(result.summary).toContain("(unknown)");
  });
  it("withholds a malformed stored text field without formatting it in " + mode, async () => {
    const turn = JSON.parse(JSON.stringify({ kind: "user", text: [secret], at: 1 })) as ConversationTurn;
    const result = await invoke([turn], { from: 0 }, mode);
    expect(result.status).toBe("ok");
    expect(result.summary).toContain("[invalid stored field]");
    expect(JSON.stringify(result)).not.toContain(secret);
  });
}


for (const mode of ["local", "cloud"] as const) {
  it("masks a credential formed by snippet whitespace normalization before cutting in " + mode, async () => {
    const key = "aZ9vB7tQr8L2 mN4pF6sD1hJ3kW5xY0cE";
    const text = "needle " + "x".repeat(215) + key.replace(" ", "  ") + " suffix ".repeat(50);
    const result = await invoke([{ kind: "user", text, at: 1 }], { query: "needle" }, mode, key);
    expect(result.summary).not.toContain(key.slice(0, 10));
    expect(result.fullOutput ?? "").not.toContain(key.slice(0, 10));
  });
  it("masks normalized record line endings before cutting in " + mode, async () => {
    const key = "aZ9vB7tQr8L2\nmN4pF6sD1hJ3kW5xY0cE";
    const text = "x".repeat(3980) + key.replace("\n", "\r\n") + " suffix";
    const result = await invoke([{ kind: "user", text, at: 1 }], { from: 0 }, mode, key);
    expect(result.summary).not.toContain(key.slice(0, 10));
    expect(result.fullOutput ?? "").not.toContain(key.slice(0, 10));
  });
}

it("preserves nonsecret CRLF inside rendered JSON arguments", async () => {
  const result = await invoke([{ kind: "assistant_tool_call", tool: "fixture", args: { text: "first\r\nsecond" }, at: 1 },
    { kind: "tool_result", tool: "fixture", status: "ok", summary: "done", at: 2 }], { from: 0 }, "local");
  expect(result.summary).toContain('first\\r\\nsecond');
});


for (const mode of ["local", "cloud"] as const) {
  it.each(["user", "reply", "result", "tool", "argument", "argument-key"])("normalizes and masks the complete search %s before its first cut in " + mode, async surface => {
    const key = "aB8sZ0tF4mR9 X7pQ2nL6wV3jH5d";
    const padded = (length: number) => "x".repeat(length) + " needle " + key.replace(" ", "  ") + " suffix";
    const turns: ConversationTurn[] = surface === "user" ? [{ kind: "user", text: padded(3966), at: 1 }]
      : surface === "reply" ? [{ kind: "assistant_reply", text: padded(3966), at: 1 }]
      : surface === "result" ? [{ kind: "tool_result", tool: "fixture", status: "ok", summary: padded(3966), at: 1 }]
      : [{ kind: "assistant_tool_call", tool: surface === "tool" ? padded(80) : "fixture",
        args: surface === "argument-key" ? { [padded(60)]: "value" } : { text: surface === "argument" ? padded(165) : "ordinary" }, at: 1 }];
    if (turns[0]?.kind === "assistant_tool_call") turns.push({ kind: "tool_result", tool: "fixture", status: "ok", summary: "done", at: 2 });
    const result = await invoke(turns, { query: "needle" }, mode, key);
    expect(result.summary).toContain("needle");
    for (const shown of [result.summary, result.fullOutput ?? result.summary]) expect(shown).not.toContain(key.slice(0, 10));
  });
}
it("preserves original whitespace when rereading a record instead of searching it", async () => {
  const text = "first  second\tthird";
  const result = await invoke([{ kind: "user", text, at: 1 }], { from: 0 }, "local");
  expect(result.summary).toContain(text);
});


for (const mode of ["local", "cloud"] as const) {
  it.each([3, 4])("keeps the cursor on the first omitted framed record after %i expanding records in " + mode, async expanding => {
    const turns: ConversationTurn[] = Array.from({ length: expanding }, (_, at) => ({ kind: "user", text: `RECORD${at} ` + "<|im_start|>".repeat(320), at }));
    const sentinel = `UNIQUE-RECORD-${expanding}-END`;
    turns.push({ kind: "user", text: sentinel, at: expanding });
    const state = fixture(turns);
    const registry = new ToolRegistry(); registry.register(buildConversationHistoryTool({ source: { load: () => state } }));
    const context = { sessionId: state.id, workingDir: state.workingDir, stepIndex: 0, signal: new AbortController().signal, modelMode: mode, incognito: true };
    let from = 0; let found = false;
    while (from < state.turns.length) {
      const page = await registry.invoke("conversation.history", { from, count: 40 }, context);
      const to = page.details.to as number;
      expect(to).toBeGreaterThan(from);
      for (const shown of [page.summary, page.fullOutput ?? page.summary]) {
        expect(Buffer.byteLength(shown)).toBeLessThanOrEqual(16_000);
        expect(isWrappedUntrusted(shown.slice(shown.indexOf("\n") + 1), "EXTERNAL CONTENT")).toBe(true);
        for (let index = from; index < to; index++) expect(shown).toContain(`#${index} `);
        if (to > expanding) expect(shown).toContain(sentinel);
      }
      if (from === 0) expect(page.truncated).toBe(true);
      found ||= page.summary.includes(sentinel);
      from = to;
    }
    expect(found).toBe(true);
  });
  it("keeps complete multiline record membership in the summary and cursor in " + mode, async () => {
    const turns: ConversationTurn[] = [{ kind: "user", text: "FIRST-RECORD " + "line\n".repeat(500), at: 1 },
      { kind: "user", text: "SECOND-RECORD", at: 2 }];
    const result = await invoke(turns, { from: 0 }, mode);
    expect(result.summary).toContain("#0 user: FIRST-RECORD");
    expect(result.summary).toContain("#1 user: SECOND-RECORD");
    expect(result.details.to).toBe(3);
  });
}


for (const mode of ["local", "cloud"] as const) {
  it.each(["string", "keys", "array", "key-string", "depth", "nodes", "field-bytes"])("reports internal argument %s loss in page metadata in " + mode, async kind => {
    const args = kind === "string" ? { text: "X".repeat(1000) }
      : kind === "keys" ? Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`key${i}`, `value${i}`]))
      : kind === "array" ? { values: Array.from({ length: 9 }, (_, i) => i) }
      : kind === "key-string" ? { ["k".repeat(90) + "EXCLUDED-SUFFIX"]: "value" }
      : kind === "depth" ? { a: { b: { c: { d: { e: "EXCLUDED-DEPTH" } } } } }
      : kind === "nodes" ? { values: Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => 1)) }
      : { text: "😀".repeat(20_000) };
    const result = await invoke([{ kind: "assistant_tool_call", tool: "fixture", args, at: 1 },
      { kind: "tool_result", tool: "fixture", status: "ok", summary: "done", at: 2 }], { from: 0, count: 40 }, mode);
    expect(result.truncated).toBe(true);
    expect(result.details).toMatchObject({ from: 0, to: 3, compacted: 3, truncated: true });
    if (mode === "local") expect(result.fullOutputTruncated).toBe(true);
    expect(Buffer.byteLength(result.summary)).toBeLessThanOrEqual(16_000);
    expect(isWrappedUntrusted(result.summary.slice(result.summary.indexOf("\n") + 1), "EXTERNAL CONTENT")).toBe(true);
    if (kind === "keys") expect(result.summary).not.toContain('"key8"');
    if (kind === "array") expect(result.summary).not.toContain(",8]");
    if (kind === "key-string") expect(result.summary).not.toContain("EXCLUDED-SUFFIX");
    if (kind === "depth") expect(result.summary).not.toContain("EXCLUDED-DEPTH");
    if (kind === "field-bytes") expect(result.summary).toContain("[field omitted: redaction budget]");
  });
  it("keeps complete short arguments and intentional safe replacements untruncated in " + mode, async () => {
    let reads = 0;
    const args = { short: "text", values: [1, true, null], credential: secret, toJSON: () => { throw new Error("must not serialize"); } };
    Object.defineProperty(args, "accessor", { enumerable: true, get() { reads++; return "excluded getter value"; } });
    const result = await invoke([{ kind: "assistant_tool_call", tool: "fixture", args, at: 1 },
      { kind: "tool_result", tool: "fixture", status: "ok", summary: "done", at: 2 }], { from: 0 }, mode);
    expect(reads).toBe(0);
    expect(result.truncated).toBe(false);
    expect(result.details).toMatchObject({ to: 3, truncated: false });
    if (mode === "local") expect(result.fullOutputTruncated).toBe(false);
    expect(result.summary).toContain('[1,true,null]');
    expect(result.summary).toContain("[unreadable]");
    expect(result.summary).toContain("[unsupported]");
    expect(result.summary).not.toContain(secret);
    expect(result.summary).not.toContain("excluded getter value");
  });
}

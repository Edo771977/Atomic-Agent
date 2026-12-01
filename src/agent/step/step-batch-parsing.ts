import { resolveToolName } from "../tool-name-resolution.js";
import { resolveBatchToolNames } from "./step-unknown-tools.js";
import type { StepContext, StepDependencies } from "./step-contract.js";
import type { PreparedStepInference } from "./step-inference.js";
import type { CompletionResult } from "../../llm/llama-server-client.js";
import type { ToolCallBatch } from "../../llm/grammar/tool-call-grammar.js";
import type { StepBatchPolicy } from "./step-batch-policy.js";
import type { ParseDeps, ToolCallBatchParseResult } from "./step-parsing.js";
import { tryParseToolCalls, parseDepsFor, rawPreview, logTextPreview, replyFallbackBatch } from "./step-parsing.js";
import { validateBatch } from "./step-batch-policy.js";
import { GrammarError } from "../../llm/index.js";
import { extractReasoning, parseToolCalls } from "../../llm/grammar/tool-call-grammar.js";
import { completionAssumesOpenReasoning, getReasoningTagOptions, normalizeContent, resolveReasoning } from "./step-reasoning.js";
import { judgeRepairedBatch, repairRefusedError } from "./step-json-repair.js";
import { repairJsonText } from "../../llm/grammar/repair-tool-call-json.js";

export interface StepBatchParsingArgs {
  /** executeStep admits execution intent; the standalone parser keeps main's salvage contract. */
  requireInitialFormat?: boolean;
  ctx: StepContext;
  deps: StepDependencies;
  prepared: PreparedStepInference;
  completion: CompletionResult;
  policy: StepBatchPolicy;
  assumesOpenReasoning: (completion: CompletionResult) => boolean;
  /**
   * Rewrites the parsed batch before the step's policies see it; `null`
   * rejects it. The cut-answer continuation (ATO-1031) joins its reply
   * text here, so a reply batched with work is still read as a
   * progress note on the joined text.
   */
  rewrite?: (batch: ToolCallBatch) => ToolCallBatch | null;
}

export function parseStepBatch(args: StepBatchParsingArgs): ToolCallBatchParseResult {
  const { deps, prepared, completion, policy } = args;
  const { stepDescriptors, thinkingOff } = prepared;
  const initialParseDeps = parseDepsFor(completion, deps);

  let parsed = tryParseToolCalls(
    completion,
    deps.profile,
    initialParseDeps,
    // The list the REQUEST was built from — the strict-widened map must
    // come from the same array the wire payload did.
    stepDescriptors,
    thinkingOff,
  );
  if (args.requireInitialFormat || args.ctx.loopSummary) {
    policy.recordNativeParse(completion, parsed.ok && initialParseDeps.toolTransport === "native_tools" && !!completion.toolCalls?.length);
    parsed = admitTaggedQuotes(args, completion, parsed);
  }
  parsed = readForeignShapes(args, completion, parsed);
  parsed = admitRepairedJson(args, completion, parsed);
  parsed = admitProseWithoutGrammar(args, completion, parsed, args.requireInitialFormat === true);
  if (args.ctx.loopSummary && parsed.ok && !policy.nativeCallsFrom(completion) && !policy.isTaggedQuoteReply(completion) &&
    !hasCompleteCallIntent(args, completion, parsed.batch)) {
    parsed = { ok: false, error: new Error("tool-call text is not a complete supported value") };
  }
  parsed = rewriteParsedBatch(args, parsed);
  if (parsed.ok) {
    const taken = policy.takeProgressNote(parsed.batch, completion);
    policy.setProgressNote(taken.note);
    parsed = { ok: true, batch: taken.batch };
    const validation = validateBatch(parsed.batch, deps.registry);
    if (!validation.ok) {
      // Try the cheap mechanical fixes first, in order:
      //   1. Wave split (issue #111): an oversized batch whose calls
      //      are ALL `pure_read` and schema-valid runs deterministically
      //      in bounded waves — no LLM repair round-trip.
      //   2. Approval-gated trim: a batch whose only failure is
      //      "approval-gated tools must be solo" (and is NOT oversized)
      //      trims to the first approval-gated call.
      // Anything else (terminal verbs in a batch, oversized mixed
      // batches, unknown resource class) still routes through the model
      // so it can re-plan.
      const split = policy.trySplitPureReadWaves(parsed.batch);
      if (split !== null) {
        parsed = split;
      } else {
        const trimmed = policy.tryTrimApprovalGated(parsed.batch, validation.error);
        if (trimmed !== null) {
          parsed = trimmed;
        } else {
          parsed = { ok: false, error: validation.error };
        }
      }
    }
  }
  return parsed;
}

export function finishStepBatchRepair(
  args: StepBatchParsingArgs,
  completion: CompletionResult,
  retryParseDeps: ParseDeps,
): { ok: true; batch: ToolCallBatch } {
  const { ctx, deps, prepared, policy, assumesOpenReasoning } = args;
  // The descriptors the request was BUILT from, as in the first parse:
  // the strict-widened and wire-name maps must match the wire.
  const { stepDescriptors, thinkingOff } = prepared;

  let parsed = tryParseToolCalls(
    completion,
    deps.profile,
    retryParseDeps,
    stepDescriptors,
    thinkingOff,
  );
  if (args.requireInitialFormat || args.ctx.loopSummary) {
    policy.recordNativeParse(completion, parsed.ok && retryParseDeps.toolTransport === "native_tools" && !!completion.toolCalls?.length);
    parsed = admitTaggedQuotes(args, completion, parsed);
  }
  parsed = readForeignShapes(args, completion, parsed);
  parsed = admitRepairedJson(args, completion, parsed);
  // Repair prose uses the same admission rule before the fork continuation rewriter.
  parsed = admitProseWithoutGrammar(args, completion, parsed);
  parsed = requireRepairFormat(args, completion, retryParseDeps, parsed);
  parsed = rewriteParsedBatch(args, parsed);
  if (parsed.ok) {
    const taken = policy.takeProgressNote(parsed.batch, completion);
    policy.setProgressNote(taken.note);
    parsed = { ok: true, batch: taken.batch };
    const validation = validateBatch(parsed.batch, deps.registry);
    if (!validation.ok) {
      // Same mechanical-fix shortcuts for the post-repair attempt:
      // if the model came back from repair with another oversized
      // pure-read batch (wave split) or another approval-gated batch
      // (trim), fix it mechanically instead of escalating to
      // `GrammarError`. Surfaces in the same event/metric pair.
      const split = policy.trySplitPureReadWaves(parsed.batch);
      if (split !== null) {
        parsed = split;
      } else {
        const trimmed = policy.tryTrimApprovalGated(parsed.batch, validation.error);
        if (trimmed !== null) {
          parsed = trimmed;
        } else {
          parsed = { ok: false, error: validation.error };
        }
      }
    }
  }
  if (!parsed.ok) {
    deps.logger?.warn("tool-call parse failed after retry", {
      sessionId: ctx.session.id,
      stepIndex: ctx.stepIndex,
      rawLength: completion.content.length,
      rawPreview: logTextPreview(completion.content),
    });
    // Last resort: the model talked instead of emitting a call (small
    // models routinely answer "hi" in plain prose even under the
    // grammar). Wrap that prose as a `reply` so the turn closes with
    // the model's text — same degradation the `native_tools` path
    // already applies — instead of failing the whole loop. Only
    // reasoning came back? Then there is no answer to deliver and the
    // `GrammarError` still stands.
    const fallback = replyFallbackBatch(
      completion,
      deps.profile,
      assumesOpenReasoning(completion),
    );
    if (fallback === null) {
      throw new GrammarError(
        parsed.error.message,
        rawPreview(completion.content),
        {
          cause: parsed.error,
          path: "repair_failed",
          transport: retryParseDeps.toolTransport,
          grammarSkipped: completion.grammarSkipped === true,
        },
      );
    }
    deps.logger?.warn("degrading unparseable completion to a reply", {
      sessionId: ctx.session.id,
      stepIndex: ctx.stepIndex,
      reason: parsed.error.message,
    });
    parsed = { ok: true, batch: fallback };
  }
  return parsed;
}

/** Complete parser-accepted values run; embedded or malformed calls become a neutral reply. */
function requireRepairFormat(
  args: StepBatchParsingArgs,
  completion: CompletionResult,
  parseDeps: ParseDeps,
  parsed: ToolCallBatchParseResult,
): ToolCallBatchParseResult {
  if ((args.requireInitialFormat || args.ctx.loopSummary) && args.policy.isTaggedQuoteReply(completion)) return parsed;
  if (parseDeps.toolTransport === "native_tools" && completion.toolCalls?.length) return parsed;
  const neutral = (): ToolCallBatchParseResult => ({ ok: true, batch: { kind: "batch", calls: [{ tool: "reply", args: { text: "The model produced a malformed tool call." } }] } });
  if (!parsed.ok) return parsed;
  return hasCompleteCallIntent(args, completion, parsed.batch) ? parsed : neutral();
}

/** Shared W10.2 evidence; ordinary initial native/CLI parsing stays unchanged. */
function hasCompleteCallIntent(
  args: Pick<StepBatchParsingArgs, "deps" | "assumesOpenReasoning">,
  completion: CompletionResult,
  batch: ToolCallBatch,
): boolean {
  const text = formatEvidence(args, completion);
  return (batch.calls.every(call => call.tool === "reply") && !callLike(text)) || hasCompleteCallValue(text, batch);
}

/** A closed visible tagged example is data; scratch-space examples never become replies. */
function admitTaggedQuotes(
  args: StepBatchParsingArgs,
  completion: CompletionResult,
  parsed: ToolCallBatchParseResult,
): ToolCallBatchParseResult {
  const { policy } = args;
  const tagged = policy.taggedTextOf(completion);
  if (tagged === null || tagged.raw.quotedBlocks === 0 || tagged.raw.unparsedBlocks > 0 || policy.nativeCallsFrom(completion)) return parsed;
  if ((tagged.visible?.quotedBlocks ?? 0) > 0) {
    policy.markTaggedQuoteReply(completion);
    const reasoning = resolveReasoning(completion, args.deps.profile, args.assumesOpenReasoning(completion));
    return { ok: true, batch: { kind: "batch", calls: [{ tool: "reply", args: { text: tagged.text.trim() }, ...(reasoning ? { reasoning } : {}) }], ...(reasoning ? { reasoning } : {}) } };
  }
  // An actual complete final call may follow examples in open reasoning.
  if (parsed.ok && hasCompleteCallIntent(args, completion, parsed.batch)) return parsed;
  policy.holdTaggedQuotes(completion);
  return { ok: true, batch: { kind: "batch", calls: [{ tool: "reply", args: { text: "The model produced an unparsed tagged tool call." } }] } };
}

/** Use main's mechanical syntax repair only when the parser needed it too. */
function hasCompleteCallValue(text: string, batch: ToolCallBatch): boolean {
  const candidate = text.replace(/^```[A-Za-z0-9_-]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```\s*$/, "$1").trim();
  let value: unknown;
  try { value = JSON.parse(candidate); }
  catch { value = batch.jsonRepair === undefined ? undefined : repairJsonText(candidate)?.value; }
  return value !== null && typeof value === "object";
}

/** Keep the raw suffix: reasoning extraction alone can discard trailing prose. */
function formatEvidence(args: Pick<StepBatchParsingArgs, "deps" | "assumesOpenReasoning">, completion: CompletionResult): string {
  const options = getReasoningTagOptions(args.deps.profile);
  const open = options.openTag ?? "<think>", close = options.closeTag ?? "</think>";
  const escape = (tag: string) => tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const normalized = normalizeContent(completion, args.deps.profile, args.assumesOpenReasoning(completion));
  const text = (normalized.includes(close)
    ? normalized.replace(new RegExp(`${escape(open)}[\\s\\S]*?${escape(close)}`, "g"), "") : normalized).trim();
  const at = text.indexOf(open);
  if (at < 0 || text.slice(0, at).trim()) return text;
  let tail = text.slice(at + open.length).trim();
  while (tail.startsWith(open)) tail = tail.slice(open.length).trimStart();
  const body = extractReasoning(normalized, options).body.trim();
  const start = body ? tail.lastIndexOf(body) : -1;
  if (start >= 0 && tail.endsWith("```")) {
    const fence = tail.lastIndexOf("```", start);
    if (fence >= 0 && !tail.slice(tail.lastIndexOf("\n", fence - 1) + 1, fence).trim() &&
      /^```[A-Za-z0-9_-]*[ \t]*\r?\n[ \t\r\n]*$/.test(tail.slice(fence, start))) return tail.slice(fence);
  }
  // A final call may follow the last reasoning line; inline examples keep
  // their introducing text and therefore fail the whole-value proof.
  return start >= 0 && !tail.slice(tail.lastIndexOf("\n", start - 1) + 1, start).trim()
    ? tail.slice(start).trim() : tail;
}

function rewriteParsedBatch(args: StepBatchParsingArgs, parsed: ToolCallBatchParseResult): ToolCallBatchParseResult {
  if (!parsed.ok || args.rewrite === undefined) return parsed;
  // The continuation rewriter matches literal `reply`. Resolve its identity
  // before it joins text, then let policy extract the joined progress note.
  const rewritten = args.rewrite(resolveBatchToolNames(args.ctx, args.deps, parsed.batch));
  return rewritten === null
    ? { ok: false, error: new Error("the batch was not accepted by the step's rewrite") }
    : { ok: true, batch: rewritten };
}

/**
 * A completion the server produced WITHOUT the grammar (ATO-1675) may
 * carry a call in a shape our grammar never writes: llama.cpp's generic
 * `{"tool_calls": [...]}` envelope or OpenAI `function` entries. Read
 * those on such a completion only, after our own shape failed, so the
 * grammar path and the native-tools salvage keep reading what they did.
 * A batch this finds still passes `admitRepairedJson` like any other.
 */
function readForeignShapes(
  args: Pick<StepBatchParsingArgs, "deps" | "prepared">,
  completion: CompletionResult,
  parsed: ToolCallBatchParseResult,
): ToolCallBatchParseResult {
  if (parsed.ok || completion.grammarSkipped !== true) return parsed;
  const { profile } = args.deps;
  try {
    const batch = parseToolCalls(
      normalizeContent(
        completion,
        profile,
        completionAssumesOpenReasoning(profile, "grammar", args.prepared.thinkingOff),
      ),
      getReasoningTagOptions(profile),
      { repairJson: true, foreignShapes: true },
    );
    return { ok: true, batch };
  } catch {
    return parsed;
  }
}

/**
 * A call-looking JSON value somewhere in a reply body: an object with a
 * key only a call is named with (`tool`, `action`, `function`,
 * `tool_calls`), or with both `name` and an argument key (`arguments`,
 * `args`, `parameters`) in any order, keys quoted with either quote. It
 * finds a whole call, a call inside a ```json fence, an OpenAI or
 * llama.cpp-shaped one, one whose call key comes after a long field or a
 * nested object (`{"thought": "...", "tool": ...}`, `{"args": {...},
 * "tool": ...}`), and a call cut off inside an object that opens with
 * `name`. Ordinary prose does not match: a fenced code answer, a `[1]`
 * citation, `{braces}` in a sentence, a quoted `"tool":` outside any
 * object, a JSON example with a bare `name` (a package.json).
 *
 * It is one pass over the text with a stack of open `{`/`[`, reading
 * keys only inside an object, and only the first and last `SCAN_CHARS`
 * of a long text are read, so the cost is linear in the text: it runs
 * on the step's thread, on whatever a model wrote.
 */
const SCAN_CHARS = 16_000;
const CALL_KEYS = new Set(["tool", "function", "tool_calls"]);
const ARG_KEYS = new Set(["arguments", "args", "parameters"]);

/** The parts of `text` worth scanning: all of it when short, else its head and tail. */
function scanWindows(text: string): string[] {
  return text.length <= SCAN_CHARS * 2
    ? [text]
    : [text.slice(0, SCAN_CHARS), text.slice(-SCAN_CHARS)];
}

interface OpenValue {
  object: boolean;
  keys: number;
  name: boolean;
  args: boolean;
  nameFirst: boolean;
}

function isSpace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

/** Index of the next non-space char at or after `from`, or `text.length`. */
function skipSpace(text: string, from: number): number {
  let i = from;
  while (i < text.length && isSpace(text[i]!)) i += 1;
  return i;
}

/**
 * End (exclusive) of the string opening at `start`. A double-quoted one
 * runs to its closing quote even across raw newlines (a model writes
 * multi-line values without the grammar); a single-quoted one also ends
 * at a raw newline, so a prose apostrophe cannot swallow what follows.
 */
function stringEnd(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\") i += 2;
    else if (ch === quote) return i + 1;
    else if (ch === "\n" && quote === "'") return i;
    else i += 1;
  }
  return text.length;
}

function scanForCall(text: string, endsText: boolean): boolean {
  const stack: OpenValue[] = [];
  let prev = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "{" || ch === "[") {
      stack.push({ object: ch === "{", keys: 0, name: false, args: false, nameFirst: false });
    } else if (ch === "}" || ch === "]") {
      const object = ch === "}";
      while (stack.length > 0 && stack.pop()!.object !== object) {
        // drop values a mismatched closer leaves open
      }
    } else if (
      stack.length > 0 &&
      (ch === '"' || (ch === "'" && (prev === "{" || prev === "," || prev === ":" || prev === "[")))
    ) {
      const end = stringEnd(text, i);
      const top = stack[stack.length - 1]!;
      if (top.object && text[end - 1] === ch && text[skipSpace(text, end)] === ":") {
        const key = text.slice(i + 1, end - 1);
        if (CALL_KEYS.has(key)) return true;
        if (key === "name" || key === "action") {
          top.name = true;
          if (key === "name" && top.keys === 0) top.nameFirst = true;
        }
        if (ARG_KEYS.has(key)) top.args = true;
        if (top.name && top.args) return true;
        top.keys += 1;
      }
      prev = ch;
      i = end;
      continue;
    }
    if (!isSpace(ch)) prev = ch;
    i += 1;
  }
  // Cut off inside an object that opened with `name`; a head window's
  // own cut proves nothing.
  return endsText && stack.some((open) => open.object && open.nameFirst);
}

export function callLike(text: string): boolean {
  if (!text.includes("{")) return false;
  const windows = scanWindows(text);
  return windows.some((part, index) => scanForCall(part, index === windows.length - 1));
}

/**
 * A completion the server produced WITHOUT the grammar (ATO-1675: it
 * refused ours, so the client stopped sending it) is free text, and
 * prose there is the model's answer, not a botched call: read it as a
 * `reply` at once, the way the native-tools path reads content that
 * carries no tool call, instead of spending a repair round-trip that,
 * with no grammar either, rewrites or loses the answer.
 *
 * Not `replyFallbackBatch`: that refuses any body that opens with `{`
 * or `[`, which here is an ordinary answer. The only body refused is
 * one that holds a call-looking value (`callLike`): it may be a call
 * that did not parse, or one `admitRepairedJson` refused, and goes to
 * repair as before instead of showing raw JSON to the user.
 */
function admitProseWithoutGrammar(
  args: Pick<StepBatchParsingArgs, "ctx" | "deps" | "assumesOpenReasoning" | "policy">,
  completion: CompletionResult,
  parsed: ToolCallBatchParseResult,
  checkInitialFormat = false,
): ToolCallBatchParseResult {
  if (completion.grammarSkipped !== true) return parsed;
  if (checkInitialFormat && args.policy.isTaggedQuoteReply(completion)) return parsed;
  if (parsed.ok && parsed.batch.calls.some((call) =>
    resolveToolName(call.tool, args.deps.registry) !== null
  )) {
    if (!checkInitialFormat || (parseDepsFor(completion, args.deps).toolTransport === "native_tools" && completion.toolCalls?.length)) return parsed;
    return hasCompleteCallIntent(args, completion, parsed.batch)
      ? parsed : { ok: false, error: new Error("tool-call text is not a complete supported value") };
  }
  const { profile } = args.deps;
  const assumeOpen = args.assumesOpenReasoning(completion);
  const text = extractReasoning(
    normalizeContent(completion, profile, assumeOpen),
    getReasoningTagOptions(profile),
  ).body.trim();
  if (text.length === 0 || callLike(text)) return parsed;
  const reasoning = resolveReasoning(completion, profile, assumeOpen);
  const fallback: ToolCallBatch = {
    kind: "batch",
    calls: [{ tool: "reply", args: { text }, ...(reasoning.length > 0 ? { reasoning } : {}) }],
    ...(reasoning.length > 0 ? { reasoning } : {}),
  };
  args.deps.logger?.info("reading a reply served without the grammar", {
    sessionId: args.ctx.session.id,
    stepIndex: args.ctx.stepIndex,
  });
  return { ok: true, batch: fallback };
}

/**
 * A batch the parser could only read after a mechanical JSON repair
 * (ATO-637) runs only when `judgeRepairedBatch` vouches for every call;
 * otherwise it is a parse failure like before, with the reason. Either
 * way the log says a repair happened, so its rate can be read off.
 */
function admitRepairedJson(
  args: Pick<StepBatchParsingArgs, "ctx" | "deps">,
  completion: CompletionResult,
  parsed: ToolCallBatchParseResult,
): ToolCallBatchParseResult {
  if (!parsed.ok || parsed.batch.jsonRepair === undefined) return parsed;
  const { ctx, deps } = args;
  const repair = parsed.batch.jsonRepair;
  const fields = {
    sessionId: ctx.session.id,
    stepIndex: ctx.stepIndex,
    fixes: repair.fixes.join(", "),
    tools: parsed.batch.calls.map((call) => call.tool).join(", "),
  };
  const verdict = judgeRepairedBatch(
    parsed.batch,
    completion,
    deps.registry,
    ctx.toolDescriptors,
  );
  if (!verdict.accept) {
    deps.logger?.info("tool-call JSON repair not used", {
      ...fields,
      reason: verdict.reason,
    });
    return { ok: false, error: repairRefusedError(verdict.reason) };
  }
  deps.logger?.info("tool-call JSON repaired", fields);
  return parsed;
}

import { createToolTextInspector, inspectToolText, type ToolTextInspector } from "../../llm/grammar/tool-text-analysis.js";
import { BatchValidationError } from "./step-errors.js";
import { callLike, toolSchemaArguments } from "./step-call-shape.js";
export { callLike } from "./step-call-shape.js";
import { resolveToolName } from "../tool-name-resolution.js";
import { resolveBatchToolNames } from "./step-unknown-tools.js";
import type { StepContext, StepDependencies } from "./step-contract.js";
import type { PreparedStepInference } from "./step-inference.js";
import type { CompletionResult } from "../../llm/llama-server-client.js";
import type { ToolCallBatch } from "../../llm/grammar/tool-call-grammar.js";
import type { StepBatchPolicy } from "./step-batch-policy.js";
import type { ParseDeps, ToolCallBatchParseResult } from "./step-parsing.js";
import { tryParseToolCalls, parseDepsFor, rawPreview, logTextPreview, replyFallbackBatch } from "./step-parsing.js";
import { validateBatch, callArgsSchemaValid } from "./step-batch-policy.js";
import { getDefaultArgsJsonSchema } from "../../prompt/default-tool-args-schemas.js";
import { canonicalArgs } from "../../tools/argument-aliases.js";
import { GrammarError } from "../../llm/index.js";
import { parseToolCalls } from "../../llm/grammar/tool-call-grammar.js";
import { completionAssumesOpenReasoning, completionFreeText, completionHasUnclosedReasoning, completionToolFormatText, getReasoningTagOptions, normalizeContent, resolveReasoning } from "./step-reasoning.js";
import { judgeRepairedBatch, repairRefusedError } from "./step-json-repair.js";
import { createJsonRepairer, repairJsonText, mergeJsonRepair, type JsonRepairer } from "../../llm/grammar/repair-tool-call-json.js";

class MalformedFlatCallError extends Error {}

export interface StepBatchParsingArgs {
  inspectText?: ToolTextInspector;
  repairText?: JsonRepairer;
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
  const { deps, completion, policy } = args;
  let parsed = parseCompletion(args, completion, parseDepsFor(completion, deps));
  parsed = readForeignShapes(args, completion, parsed);
  parsed = admitNamedData(args, completion, parsed, true);
  parsed = admitRepairedJson(args, completion, parsed);
  parsed = admitProseWithoutGrammar(args, completion, parsed);
  parsed = requireToolCallFormat(args, completion, parseDepsFor(completion, deps), parsed, true);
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
  const { ctx, deps, policy, assumesOpenReasoning } = args;
  let parsed = parseCompletion(args, completion, retryParseDeps);
  parsed = readForeignShapes(args, completion, parsed);
  parsed = admitNamedData(args, completion, parsed);
  parsed = admitRepairedJson(args, completion, parsed);
  // Repair prose uses the same admission rule before the fork continuation rewriter.
  parsed = admitProseWithoutGrammar(args, completion, parsed);
  const redacted = explicitReply(args, completion, retryParseDeps, parsed) ? parsed : redactRepairReplies(parsed, deps.registry, ctx.toolDescriptors, args.inspectText);
  // A synthesized safe terminal response needs no tool-execution evidence.
  // Mixed batches still prove the format of their non-terminal calls.
  parsed = redacted !== parsed && redacted.ok && redacted.batch.calls.every((call) => call.tool === "reply")
    ? redacted
    : requireToolCallFormat(args, completion, retryParseDeps, redacted);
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
    let fallback = replyFallbackBatch(
      completion,
      deps.profile,
      assumesOpenReasoning(completion),
      args.inspectText,
    );
    if (fallback === null && !(parsed.error instanceof BatchValidationError) && callLike(
      completionToolFormatText(completion, deps.profile, assumesOpenReasoning(completion), args.inspectText), deps.registry, ctx.toolDescriptors, args.inspectText,
    )) {
      fallback = { kind: "batch", calls: [{ tool: "reply", args: { text: "The model produced a malformed tool call." } }] };
    }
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
    parsed = redactRepairReplies({ ok: true, batch: fallback }, deps.registry, ctx.toolDescriptors, args.inspectText);
  }
  if (!parsed.ok) throw parsed.error;
  return parsed;
}

/** Repair a whole candidate before salvage can select JSON inside a quoted reply. */
function parseCompletion(args: StepBatchParsingArgs, completion: CompletionResult, parseDeps: ParseDeps): ToolCallBatchParseResult {
  const repairText = args.repairText ??= createJsonRepairer(repairJsonText);
  args.inspectText ??= createToolTextInspector(inspectToolText);
  let fixed: ReturnType<JsonRepairer> = null;
  let input = completion;
  if (!(parseDeps.toolTransport === "native_tools" && completion.toolCalls?.length)) {
    const reasoningOnly = parseDeps.toolTransport === "native_tools" && completion.content.trim().length === 0;
    const original = reasoningOnly ? completion.reasoningContent : completion.content;
    const text = formatText(args, completion, parseDeps);
    const start = text.search(/[[{]/);
    if (text[start] === "[" && completionHasUnclosedReasoning(completion, args.deps.profile, args.assumesOpenReasoning(completion)) &&
      !args.inspectText(text).spans.some(span => span.kind === "array" && span.start === start && span.end === text.replace(/\s*```\s*$/, "").trimEnd().length)) {
      return { ok: false, error: new Error("unclosed reasoning requires a complete final tool-call array") };
    }
    try { JSON.parse(text); } catch {
      if (/^(?:\[|\{|```)/.test(text)) fixed = repairText(text);
    }
    const at = fixed === null ? -1 : original.lastIndexOf(text);
    if (fixed !== null && at >= 0) {
      const canonical = original.slice(0, at) + fixed.text + original.slice(at + text.length);
      input = reasoningOnly ? { ...completion, reasoningContent: canonical } : { ...completion, content: canonical };
    }
    else fixed = null;
  }
  // Use the descriptor list the request was built from on both attempts.
  const parsed = tryParseToolCalls(input, args.deps.profile, parseDeps, args.prepared.stepDescriptors, args.prepared.thinkingOff, repairText, args.inspectText);
  return parsed.ok && fixed !== null
    ? { ok: true, batch: { ...parsed.batch, jsonRepair: mergeJsonRepair(parsed.batch.jsonRepair, fixed) } }
    : parsed;
}

function formatText(args: StepBatchParsingArgs, completion: CompletionResult, parseDeps: ParseDeps): string {
  const reasoningOnly = parseDeps.toolTransport === "native_tools" && completion.content.trim().length === 0;
  const source = reasoningOnly ? { ...completion, content: completion.reasoningContent } : completion;
  return completionToolFormatText(source, args.deps.profile, reasoningOnly ? false : args.assumesOpenReasoning(completion), args.inspectText);
}

/** A complete explicit reply owns its literal text, including JSON examples. */
function explicitReply(args: StepBatchParsingArgs, completion: CompletionResult, parseDeps: ParseDeps, parsed: ToolCallBatchParseResult): boolean {
  if (!parsed.ok || !parsed.batch.calls.every(call => resolveToolName(call.tool, args.deps.registry) === "reply")) return false;
  if (parseDeps.toolTransport === "native_tools" && completion.toolCalls?.length) return true;
  const text = formatText(args, completion, parseDeps);
  let value: unknown;
  try { value = JSON.parse(text); } catch { value = (args.repairText ??= createJsonRepairer(repairJsonText))(text)?.value; }
  if (!Array.isArray(value) && !(completion.grammarSkipped === true && value !== null && typeof value === "object" && "tool_calls" in value)) return false;
  try {
    return parseToolCalls(JSON.stringify(value), {}, { repairJson: true, repairJsonText: args.repairText, inspectText: args.inspectText, foreignShapes: completion.grammarSkipped === true }).calls.every(call => resolveToolName(call.tool, args.deps.registry) === "reply");
  } catch { return false; }
}

function redactRepairReplies(parsed: ToolCallBatchParseResult, registry: StepDependencies["registry"], descriptors: StepContext["toolDescriptors"] = [], inspectText?: ToolTextInspector): ToolCallBatchParseResult {
  if (!parsed.ok) return parsed;
  let changed = false;
  const calls = parsed.batch.calls.map((call) => {
    if (resolveToolName(call.tool, registry) !== "reply" || typeof call.args.text !== "string" || !callLike(call.args.text, registry, descriptors, inspectText)) return call;
    changed = true;
    return { tool: "reply", args: { text: "The model produced a malformed tool call." } };
  });
  if (!changed) return parsed;
  const batch = { ...parsed.batch, calls };
  delete batch.reasoning;
  return { ok: true, batch };
}

/** Extraction of a JSON example from prose is not evidence of a tool request. */
function requireToolCallFormat(
  args: StepBatchParsingArgs,
  completion: CompletionResult,
  parseDeps: ParseDeps,
  parsed: ToolCallBatchParseResult,
  allowSingleObject = false,
): ToolCallBatchParseResult {
  if (!parsed.ok) return parsed;
  if (parseDeps.toolTransport === "native_tools" && completion.toolCalls?.length) return parsed;
  // Native reasoning-only salvage must prove the complete source channel,
  // rather than rejecting a clean array merely because content is empty.
  const text = formatText(args, completion, parseDeps);
  // Native content can already have been wrapped as an implicit reply.
  // Call-shaped prose must reach the safe repair fallback too; an explicit
  // reply array remains valid and may deliberately contain JSON examples.
  if (parsed.batch.calls.every((call) => call.tool === "reply") && !callLike(text, args.deps.registry, args.ctx.toolDescriptors, args.inspectText)) return parsed;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    const fixed = (args.repairText ??= createJsonRepairer(repairJsonText))(text);
    value = fixed?.value;
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value) &&
    ("name" in value || "action" in value) && !("args" in value) && !("arguments" in value)) {
    const emitted = "name" in value ? value.name : value.action;
    const tool = typeof emitted === "string" ? resolveToolName(emitted, args.deps.registry) : null;
    if (tool !== null) {
      const schema = args.ctx.toolDescriptors.find(d => d.name === tool)?.argsJsonSchema ?? getDefaultArgsJsonSchema(tool);
      const call = parsed.batch.calls[0]!;
      if (!schema || !callArgsSchemaValid({ ...call, tool, args: canonicalArgs(tool, call.args) }, args.ctx.toolDescriptors)) {
        return { ok: false, error: new MalformedFlatCallError("registered flat call arguments do not match a known schema") };
      }
    }
  }
  const foreignArray = completion.grammarSkipped === true && value !== null &&
    typeof value === "object" && "tool_calls" in value && Array.isArray(value.tool_calls);
  const singleCall = allowSingleObject && parsed.batch.kind === "single" &&
    value !== null && typeof value === "object" && !Array.isArray(value) &&
    parsed.batch.calls.every(call => resolveToolName(call.tool, args.deps.registry) !== null) &&
    callLike(text, args.deps.registry, args.ctx.toolDescriptors, args.inspectText);
  return Array.isArray(value) || foreignArray || singleCall
    ? parsed
    : { ok: false, error: new Error("tool-call text is not a complete supported call value") };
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

/** A name in a data object is not a request to invoke an unknown tool. */
function admitNamedData(args: StepBatchParsingArgs, completion: CompletionResult, parsed: ToolCallBatchParseResult, allowArgumentExamples = false): ToolCallBatchParseResult {
  if (completion.toolCalls?.length && parseDepsFor(completion, args.deps).toolTransport === "native_tools") return parsed;
  const text = completionFreeText(completion, args.deps.profile, args.assumesOpenReasoning(completion), args.inspectText);
  if (parsed.ok && parsed.batch.kind === "single" && toolSchemaArguments(parsed.batch.calls[0]!.args) &&
    !callLike(text, args.deps.registry, args.ctx.toolDescriptors, args.inspectText)) {
    return { ok: true, batch: { kind: "batch", calls: [{ tool: "reply", args: { text } }] } };
  }
  const candidates = (args.inspectText ??= createToolTextInspector(inspectToolText))(text).candidates;
  if (candidates.some(call => call.identity === "name" && resolveToolName(call.name, args.deps.registry) === null &&
    (allowArgumentExamples || !["args", "arguments", "parameters", "action_input"].some(key => call.keys.has(key)))) &&
    !callLike(text, args.deps.registry, args.ctx.toolDescriptors, args.inspectText)) {
    return { ok: true, batch: { kind: "batch", calls: [{ tool: "reply", args: { text } }] } };
  }
  let value: unknown;
  try { value = JSON.parse(text); } catch { return parsed; }
  if (value === null || typeof value !== "object" || Array.isArray(value) || !("name" in value) ||
    typeof value.name !== "string" || resolveToolName(value.name, args.deps.registry) !== null ||
    ["tool", "action", "function", "tool_calls", "args", "arguments", "parameters", "action_input"].some(key => key in value)) return parsed;
  if (callLike(text, args.deps.registry, args.ctx.toolDescriptors, args.inspectText)) return parsed;
  return { ok: true, batch: { kind: "batch", calls: [{ tool: "reply", args: { text } }] } };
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
  args: StepBatchParsingArgs,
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
      { repairJson: true, foreignShapes: true, repairJsonText: args.repairText ??= createJsonRepairer(repairJsonText), inspectText: args.inspectText },
    );
    return { ok: true, batch };
  } catch {
    return parsed;
  }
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
  args: StepBatchParsingArgs,
  completion: CompletionResult,
  parsed: ToolCallBatchParseResult,
): ToolCallBatchParseResult {
  if (completion.grammarSkipped !== true) return parsed;
  // Structured calls keep their actual transport adapter and validation path.
  if (completion.toolCalls?.length && parseDepsFor(completion, args.deps).toolTransport === "native_tools") return parsed;
  const { profile } = args.deps;
  const assumeOpen = args.assumesOpenReasoning(completion);
  // Format evidence may retain an unclosed reasoning tail for rejecting
  // embedded calls. It must never turn that tail into a visible answer.
  const text = completionFreeText(completion, profile, assumeOpen, args.inspectText);
  if (text.trim().length === 0) return parsed;
  const evidence = completionToolFormatText(completion, profile, assumeOpen, args.inspectText);
  if (parsed.ok && parsed.batch.calls.some(call => resolveToolName(call.tool, args.deps.registry) !== null) &&
    callLike(evidence, args.deps.registry, args.ctx.toolDescriptors, args.inspectText)) return parsed;
  if (callLike(evidence, args.deps.registry, args.ctx.toolDescriptors, args.inspectText)) return parsed;
  const reasoning = resolveReasoning(completion, profile, assumeOpen, args.inspectText);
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

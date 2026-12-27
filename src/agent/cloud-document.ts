import type { CompressedToolResult } from "../compressor/result-compressor.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import type { BuildPromptInput, BuiltPrompt } from "../prompt/build-prompt-types.js";
import { cloudExtraUnits, estimateTokens as estimate, estimateTokensFromCounts } from "../prompt/token-budget.js";
import type { SessionState } from "../session/session-state.js";
import { documentPart } from "./document-summary.js";
import type { LlmStreamParams, StepDependencies } from "./step/step-contract.js";

const estimateTokens = (text: string) => estimate(text, "cloud");

export interface DocumentLink extends Pick<LlmStreamParams, "tools" | "toolWireNames"> {
  input: BuildPromptInput;
  strict?: boolean;
  omitted?: ReadonlySet<string>;
}

// Price both checks made by the step and the native body. Omit the
// budget from the preview so that we can measure a rejected candidate.
function room(prompt: BuiltPrompt, link: DocumentLink): number {
  const budget = prompt.contextBudget;
  if (!budget || budget.window === null) return Infinity;
  const { tools, toolWireNames } = link;
  const step = estimateTokens(prompt.text + JSON.stringify(tools ?? []));
  const body = buildOpenAiChatBody({ prompt: prompt.text, messages: prompt.messages, tools, toolWireNames,
    modelMode: link.input.modelMode }, link.input.modelMode?.modelId ?? "", false, undefined, undefined, link.strict);
  const input = JSON.stringify({ messages: body.messages, tools: body.tools, response_format: body.response_format });
  return budget.window - budget.replyReserve - 1024 - Math.max(step, estimateTokens(input));
}

function cost(text: string) {
  return Math.max(estimateTokens(text), estimateTokens(JSON.stringify(text)));
}

// A smaller fallback may inherit an already committed result larger
// than its entire allowance. Omit whole pairs only in this request, keep
// the authoritative journal intact, and explicitly report lost evidence.
function linkedProjection(prompt: BuiltPrompt, link: DocumentLink): BuiltPrompt {
  const { omitted, input } = link;
  const journal = prompt.cloudContext;
  if (!omitted || !journal) return prompt;
  const entries = journal.entries.filter(entry => !omitted.has(entry.id));
  const view = buildPrompt({ ...input, session: { ...input.session,
    cloudContext: { ...journal, entries } } });
  const notice = "\nDocument results omitted on this smaller link. Do not claim to have read them. " +
    "Ask the user to switch to a larger window or restart with a smaller selection.";
  return { ...view, text: view.text + notice, tail: view.tail + notice,
    messages: { ...view.messages, tail: view.messages.tail + notice }, cloudContext: journal };
}

export function smallerDocumentLink(prompt: BuiltPrompt, link: DocumentLink, primary: number | null): BuiltPrompt {
  const window = prompt.contextBudget?.window;
  const journal = prompt.cloudContext;
  if (!journal || window == null || (primary !== null && window >= primary)) return prompt;
  const ids = new Set(prompt.messages.turns.flatMap(turn =>
    turn.kind === "tool_result" && turn.tool === "os.fs.read_document" && turn.status === "ok" && turn.callId
      ? [turn.callId] : []));
  if (!ids.size || room(prompt, link) >= 0) return prompt;
  const omitted = new Set(journal.entries.flatMap(({ id, turn }) =>
    (turn.kind === "tool_result" || turn.kind === "assistant_tool_call") && turn.callId && ids.has(turn.callId)
      ? [id] : []));
  link.omitted = omitted;
  return linkedProjection(prompt, link);
}

// Water-fill in tokens, returning unused shares from short documents.
function shares(lengths: number[], available: number) {
  const result = lengths.slice();
  let count = result.length;
  for (const [i, length] of [...lengths.entries()].sort((a, b) => a[1] - b[1])) {
    result[i] = Math.min(length, Math.floor(available / count--));
    available -= result[i]!;
  }
  return result;
}

// Keep the accepted prefix in counts. Each probe only scans the new
// interval, so even a nearly full document takes linear total work.
function extend(counts: { chars: number; words: number; inWord: boolean }, part: string) {
  const startsInside = counts.inWord && /^\S/.test(part);
  const trimmed = part.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return { chars: counts.chars + part.length, words: counts.words + words - Number(startsInside),
    inWord: part.length ? /\S$/.test(part) : counts.inWord };
}

export function prefixCap(text: string, tokens: number, correctedLimit = tokens) {
  let lo = 0;
  let hi = Math.min(text.length, Math.ceil(tokens * 3.6));
  let raw = { chars: 0, words: 0, inWord: false };
  let json = { chars: 1, words: 1, inWord: true }; // opening quote
  let extra = 0;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    // Keep a complete code point and its emoji neighbours for the next
    // probe. JSON escaping does not change the dense characters.
    const part = text.slice(raw.chars, mid);
    const plain = extend(raw, part);
    const wire = extend(json, JSON.stringify(part).slice(1));
    const units = extra + cloudExtraUnits(part);
    const fits = (chars: number, words: number) =>
      estimateTokensFromCounts(chars, words) <= tokens &&
      estimateTokensFromCounts(chars, words, units) <= correctedLimit;
    if (!fits(plain.chars, Math.max(1, plain.words)) || !fits(wire.chars, wire.words)) {
      hi = mid - 1;
      continue;
    }
    lo = mid;
    let end = mid - 3;
    while (end > raw.chars && (/[\udc00-\udfff\u200d\ufe0f]/.test(text[end]!) || text[end - 1] === "\u200d")) end--;
    if (end > raw.chars) {
      const accepted = text.slice(raw.chars, end);
      raw = extend(raw, accepted);
      json = extend(json, JSON.stringify(accepted).slice(1, -1));
      extra += cloudExtraUnits(accepted);
    }
  }
  return lo;
}

/** Only price this batch, before any of its turns enter the append-only journal. */
export function fitCloudDocuments(
  state: SessionState, previous: SessionState, results: readonly CompressedToolResult[], link: DocumentLink,
  compact?: StepDependencies["compactForDocument"],
): SessionState | Promise<SessionState> {
  if (link.input.modelMode?.mode !== "cloud") return state;
  const first = previous.turns.length;
  const documents = results.flatMap((result, i) => {
    const index = first + 2 * i + 1;
    const call = state.turns[index - 1];
    const turn = state.turns[index];
    if (result.tool !== "os.fs.read_document" || result.status !== "ok" || !result.summary ||
        turn?.kind !== "tool_result" || turn.tool !== result.tool || call?.kind !== "assistant_tool_call") return [];
    return [{ index, turn, args: call.args, details: result.details, latest: i === results.length - 1 }];
  });
  if (!documents.length) return state;
  const remaining = (session: SessionState) => {
    const input = { ...link.input, session };
    return room(linkedProjection(buildPrompt(input), { ...link, input }), link);
  };
  function project(state: SessionState, parts: string[]) {
    const turns = state.turns.slice();
    let latestResult = state.latestResult;
    documents.forEach(({ index, turn, latest }, i) => {
      const summary = parts[i]!;
      if (summary === turn.summary) return;
      turns[index] = { ...turn, summary, truncated: true };
      if (latest && latestResult) latestResult = { ...latestResult, summary };
    });
    return { ...state, turns, latestResult };
  }

  function fit(session: SessionState) {
    if (remaining(session) >= 0) return session;
    const empty = project(session, documents.map(() => ""));
    const input = { ...link.input, session: empty };
    const prompt = linkedProjection(buildPrompt(input), { ...link, input });
    const free = room(prompt, link);
    // At 80% per batch the next allowance is at most 16% of a fresh
    // history budget. A quarter rejects that geometric tail, while leaving
    // room for other tools. Standalone steps have no maintenance control.
    const minimum = Math.max(1024, compact ? Math.ceil(prompt.conversationCapEffective / 4) : 0);
    const share = 0.8;
    const total = Math.floor(free * share);
    if (total < minimum) return;
    const lengths = documents.map(({ turn }) => cost(turn.summary));
    // Reprice the actual continuation hints and JSON escapes as well.
    for (let allowance = total; allowance >= minimum; allowance = Math.floor(allowance / 2)) {
      const quotas = shares(lengths, allowance);
      const candidate = project(session, documents.map(({ turn, args, details }, i) => {
        if (lengths[i]! <= quotas[i]!) return turn.summary;
        // Preserve the original 80% cap in ordinary units. The density
        // premium can consume some of that headroom, leaving at least 3%
        // for framing and hints. Recheck the exact projection below.
        const quota = quotas[i]!;
        const cap = prefixCap(turn.summary, quota, Math.floor(quota * 0.97 / share));
        return documentPart(turn.summary, details, args, cap, true);
      }));
      if (remaining(candidate) >= 0) return candidate;
    }
  }

  const fitted = fit(state);
  if (fitted) return fitted;
  const warn = (disabled = false) => project(state, documents.map(() => disabled
    ? "Document cannot fit. Automatic compaction is disabled. Ask the user to run /compact or choose a larger window."
    : "Document cannot fit. Not enough free context for a useful part. Ask the user to compact history or choose a larger window."));
  const attempt = compact?.({ ...link.input, session: previous });
  if (!attempt || attempt === "disabled") return warn(attempt === "disabled");
  return attempt.then(saved => {
    if (saved.compaction === previous.compaction) return warn();
    // Keep state effects from this batch, but carry the durable checkpoint
    // and its original journal. No result or tool invocation is replayed.
    const next = { ...state, compaction: saved.compaction, cloudContext: saved.cloudContext,
      contextUsage: saved.contextUsage };
    delete next.rollingSummary;
    delete next.conversationPackStart;
    delete next.compactionWarning;
    return fit(next) ?? project(next, documents.map(() =>
      "Document cannot fit. Compaction left too little free context. Ask the user to choose a larger window."));
  });
}

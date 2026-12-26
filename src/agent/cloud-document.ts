import type { CompressedToolResult } from "../compressor/result-compressor.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import type { BuildPromptInput, BuiltPrompt } from "../prompt/build-prompt-types.js";
import { estimateTokens } from "../prompt/token-budget.js";
import type { SessionState } from "../session/session-state.js";
import { documentPart } from "./document-summary.js";
import type { LlmStreamParams } from "./step/step-contract.js";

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

function prefixCap(text: string, tokens: number) {
  let lo = 0;
  let hi = Math.min(text.length, Math.ceil(tokens * 3.6));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (cost(text.slice(0, mid)) <= tokens) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Only price this batch, before any of its turns enter the append-only journal. */
export function fitCloudDocuments(
  state: SessionState, first: number, results: readonly CompressedToolResult[], link: DocumentLink,
): SessionState {
  if (link.input.modelMode?.mode !== "cloud") return state;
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
  if (remaining(state) >= 0) return state;

  function project(parts: string[]) {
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

  const free = remaining(project(documents.map(() => "")));
  const lengths = documents.map(({ turn }) => cost(turn.summary));
  // Leave space for the next action. Recheck the entire message,
  // including hints and any JSON escapes they introduced.
  for (let total = Math.floor(free * 0.8); total > 0; total = Math.floor(total / 2)) {
    const quotas = shares(lengths, total);
    const candidate = project(documents.map(({ turn, args, details }, i) => {
      if (lengths[i]! <= quotas[i]!) return turn.summary;
      return documentPart(turn.summary, details, args, prefixCap(turn.summary, quotas[i]!), true);
    }));
    if (remaining(candidate) >= 0) return candidate;
  }
  return project(documents.map(() => "Document cannot fit. Ask the user to compact history or choose a larger window and retry."));
}

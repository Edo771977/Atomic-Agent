/**
 * What a council can cost, said before it runs (ATO-2432). Perplexity
 * notes the price grows with the number of models; here the person sees
 * the number of calls and an upper bound in dollars first, and a
 * `--max-usd` ceiling stops the council before any seat is asked.
 *
 * The typical estimate uses a short-text heuristic. The conservative
 * ceiling instead covers the maximum accepted input for each stage and
 * its output limit. A seat whose price is unknown is listed separately.
 *
 * Pure: the caller looks the prices up.
 */

import { requestBodyInputTokens } from "../provider/request-body-tokens.js";
import type { CouncilSeat } from "./council-seats.js";
import { COUNCIL_MIN_MEMBERS_TO_RANK } from "./council-rank.js";
import {
  COUNCIL_ANSWER_MAX_TOKENS,
  COUNCIL_CHAIRMAN_MAX_TOKENS,
  COUNCIL_JUDGE_MAX_TOKENS,
  COUNCIL_RANK_MAX_TOKENS,
  type CouncilStage,
} from "./run-council.js";

/** Per million tokens, as the model catalogs give it. */
export interface CouncilPricing {
  input: number;
  output: number;
}

/** How a spec is billed. */
export type CouncilPrice =
  | { kind: "free" }
  | { kind: "priced"; pricing: CouncilPricing; contextWindow?: number; maxOutputTokens?: number }
  | { kind: "unknown" };

export interface CouncilCostForecast {
  /** Requests the council makes at most. */
  calls: number;
  /** Short-text planning heuristic. It is never used for admission. */
  typicalUsd: number;
  /** Sum of the upper reservations allowed by the actual Council request envelope. */
  maxUsd: number;
  /** Specs that run locally or on a plan and add nothing. */
  free: string[];
  /** Specs with no known price; the bound does not cover them. */
  unpriced: string[];
}

/** Rough characters per token of English text. */
const CHARS_PER_TOKEN = 4;
/** Instruction text around a prompt, in tokens. */
const FRAME_TOKENS = 400;

export const COUNCIL_MAX_PROMPT_CHARS = 48_000;
// Six UTF-8 bytes per UTF-16 code unit cover JSON escaping. The envelope
// also leaves room for protocol fields and Shield substitutions. Actual
// prepared bodies are bounded by the same input estimate before reservation.
const JSON_BYTES_PER_CODE_UNIT = 6;
const JSON_ENVELOPE_BYTES = 4096;

export function councilMaximumInputTokens(stage: CouncilStage, questionChars: number, contextWindow: number): number {
  const promptChars = stage === "answer" ? questionChars : COUNCIL_MAX_PROMPT_CHARS;
  return Math.max(contextWindow, requestBodyInputTokens(promptChars * JSON_BYTES_PER_CODE_UNIT + JSON_ENVELOPE_BYTES));
}

function usd(tokensIn: number, tokensOut: number, pricing: CouncilPricing): number {
  return (tokensIn / 1_000_000) * pricing.input + (tokensOut / 1_000_000) * pricing.output;
}

export function forecastCouncilCost(options: {
  question: string;
  seats: readonly CouncilSeat[];
  judge: string;
  chairman: string | null;
  rank: boolean;
  priceOf: (spec: string) => CouncilPrice;
}): CouncilCostForecast {
  const n = options.seats.length;
  const q = Math.ceil(options.question.length / CHARS_PER_TOKEN);
  const answers = (count: number) => count * COUNCIL_ANSWER_MAX_TOKENS;
  const requests: Array<{ stage: CouncilStage; spec: string; tokensIn: number; tokensOut: number }> = [];
  for (const seat of options.seats) {
    requests.push({ stage: "answer", spec: seat.spec, tokensIn: q + FRAME_TOKENS, tokensOut: COUNCIL_ANSWER_MAX_TOKENS });
  }
  if (n >= 2) {
    requests.push({ stage: "judge", spec: options.judge, tokensIn: q + answers(n) + FRAME_TOKENS, tokensOut: COUNCIL_JUDGE_MAX_TOKENS });
  }
  if (options.rank && n >= COUNCIL_MIN_MEMBERS_TO_RANK) {
    for (const seat of options.seats) {
      requests.push({ stage: "rank", spec: seat.spec, tokensIn: q + answers(n - 1) + FRAME_TOKENS, tokensOut: COUNCIL_RANK_MAX_TOKENS });
    }
  }
  if (n >= 2 && options.chairman !== null) {
    requests.push({
      stage: "chairman",
      spec: options.chairman,
      tokensIn: q + answers(n) + COUNCIL_JUDGE_MAX_TOKENS + FRAME_TOKENS,
      tokensOut: COUNCIL_CHAIRMAN_MAX_TOKENS,
    });
  }
  const free = new Set<string>();
  const unpriced = new Set<string>();
  let typicalUsd = 0;
  let maxUsd = 0;
  for (const r of requests) {
    const price = options.priceOf(r.spec);
    if (price.kind === "free") free.add(r.spec);
    else if (price.kind === "unknown") unpriced.add(r.spec);
    else {
      const output = Math.min(r.tokensOut, price.contextWindow ?? Infinity, price.maxOutputTokens ?? Infinity);
      const maximumInput = councilMaximumInputTokens(r.stage, options.question.length, price.contextWindow ?? 0);
      typicalUsd += usd(Math.min(r.tokensIn, maximumInput), output, price.pricing);
      maxUsd += usd(maximumInput, output, price.pricing);
    }
  }
  return { calls: requests.length, typicalUsd, maxUsd, free: [...free], unpriced: [...unpriced] };
}

/** `$0.04`, or four decimals under a cent. */
function dollars(value: number, roundUp = false): string {
  const digits = value > 0 && value < 0.01 ? 4 : 2;
  const scale = 10 ** digits;
  const rounded = roundUp && Number.isFinite(value * scale) ? Math.ceil(value * scale) / scale : value;
  return `$${rounded.toFixed(digits)}`;
}

/** One line for the person, separate from the live request budget. */
export function describeCouncilCost(forecast: CouncilCostForecast): string {
  const parts = [`Up to ${forecast.calls} requests, typical estimate ${dollars(forecast.typicalUsd)}, conservative ceiling ${dollars(forecast.maxUsd, true)}`];
  const extra: string[] = [];
  if (forecast.free.length > 0) extra.push(`free: ${forecast.free.join(", ")}`);
  if (forecast.unpriced.length > 0) extra.push(`price unknown: ${forecast.unpriced.join(", ")}`);
  if (extra.length > 0) parts.push(` (${extra.join("; ")})`);
  return parts.join("");
}

/**
 * Why the council must not start under `maxUsd`, or null. A seat with no
 * known price cannot be held to a limit, so with a limit set it refuses
 * too (local and plan-billed seats are free, never "unpriced"). Both
 * reasons end the same way, so every client shows them as they are.
 */
export function councilOverBudget(forecast: CouncilCostForecast, maxUsd: number | undefined): string | null {
  if (maxUsd === undefined) return null;
  if (forecast.unpriced.length > 0) {
    const seats = forecast.unpriced.join(", ");
    const verb = forecast.unpriced.length === 1 ? "is" : "are";
    return `the price of ${seats} ${verb} unknown, so this council cannot be kept under the ${dollars(maxUsd)} limit; nothing was sent`;
  }
  if (forecast.maxUsd <= maxUsd) return null;
  return `the conservative council ceiling is ${dollars(forecast.maxUsd, true)}, over the ${dollars(maxUsd)} limit; nothing was sent`;
}

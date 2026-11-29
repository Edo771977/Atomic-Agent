/**
 * A 400 that names the one temperature a model accepts.
 *
 * Moonshot answers a Kimi K3.1 request with any temperature but 1 with
 * "invalid temperature: only 1 is allowed for this model". The static
 * rule in `model-params.ts` covers the ids we know; this reads the same
 * lesson off the wire for an id we do not, so the chat path can resend
 * once with the named value and keep it for the rest of the process
 * (`rememberAllowedTemperature`).
 *
 * Deliberately narrow: only a 400, only the "only N is allowed" phrasing,
 * and only when "temperature" is said close to it. Any other 400 is left
 * alone and fails the way it always did.
 *
 * The same file reads the other temperature lesson a 400 can carry: that
 * the model takes no temperature at all (`parseTemperatureRefused`).
 * Anthropic's newer Claude models answer the field as deprecated; the
 * static rule covers the ids we know, this covers the next one.
 */

import { httpErrorClassification } from "./http-error-classification.js";
const ONLY_ALLOWED_RE = /only\s+([0-9]+(?:\.[0-9]+)?)\s+is\s+allowed/i;

/** How far from the "only N is allowed" phrase "temperature" may be. */
const NEAR_CHARS = 160;

export function parseAllowedTemperature(text: string): number | undefined {
  const match = ONLY_ALLOWED_RE.exec(text);
  if (!match) return undefined;
  const from = Math.max(0, match.index - NEAR_CHARS);
  const to = match.index + match[0].length + NEAR_CHARS;
  if (!/temperature/i.test(text.slice(from, to))) return undefined;
  const value = Number(match[1]);
  // OpenAI-compatible temperatures live in [0, 2]; anything else is a
  // misread, not a lesson.
  if (!Number.isFinite(value) || value < 0 || value > 2) return undefined;
  return value;
}

/** The allowed temperature an HTTP error names, if it is that 400. */
export function allowedTemperatureFromError(err: unknown): number | undefined {
  if (!(err instanceof Error)) return undefined;
  if ((err as { status?: unknown }).status !== 400) return undefined;
  return parseAllowedTemperature(err.message);
}

/**
 * Words a 400 uses to refuse a field outright, as opposed to refusing its
 * value: Anthropic's newer Claude models call `temperature` deprecated
 * (ATO-1397), OpenAI's reasoning models call it an unsupported parameter,
 * strict validators call it unknown or not permitted.
 */
// Preserve main's diagnostic vocabulary and proximity, after selecting actual
// validation evidence rather than scanning request/prompt echoes.
const FIELD_REFUSED_RE =
  /\b(?:deprecated|no longer supported|not supported|unsupported|not allowed|not permitted|unknown (?:parameter|field)|unrecognized|removed)\b/gi;
const REFUSAL_NEAR_CHARS = 80;
const REQUEST_ARGUMENT_RE = /\bunrecognized request argument(?: supplied)?\s*[:=]?\s*['"`]*temperature\b/i;
const EXTRA_TEMPERATURE_RE = /\btemperature['"`:\s]*extra inputs (?:are )?not (?:permitted|allowed)\b/i;
// vLLM serializes this validation row as Python repr inside error.message.
// Admit only the canonical validation prefix; never scan its input/ctx prose.
const VLLM_EXTRA_TEMPERATURE_RE = /^\s*\[\s*\{\s*['"]type['"]\s*:\s*['"]extra_forbidden['"]\s*,\s*['"]loc['"]\s*:\s*[\[(]\s*['"]body['"]\s*,\s*['"]temperature['"]\s*,?\s*[\])]\s*,\s*['"]msg['"]\s*:\s*['"]Extra inputs are not permitted['"]/;

/** Read validation evidence only, never request echoes, Pydantic input/ctx or quoted prompts. */
function temperatureEvidence(text: string): string[] {
  const raw = text.replace(/^openai provider \d+:\s*/, "").trim();
  const evidence: string[] = [];
  function message(value: string): void {
    const diagnostic = value.replace(/\b(?:prompt|messages?|input)['"]?\s*[:=]\s*['"`][\s\S]*/gi, "")
      .replace(/;\s*request\s+(?:had|contains?|body)\b[\s\S]*/gi, "");
    const named = /\b(?:unsupported|unknown|unrecognized|deprecated|removed)\s+(?:parameter|field|value)\s*[:=]\s*['"`]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(diagnostic);
    if (named && named[1]!.toLowerCase() !== "temperature") return;
    evidence.push(VLLM_EXTRA_TEMPERATURE_RE.test(diagnostic) ? "temperature: Extra inputs are not permitted" : diagnostic);
  }
  function visit(value: unknown, depth: number): void {
    if (depth > 8) return;
    if (typeof value === "string") { message(value); return; }
    if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
    if (!value || typeof value !== "object") return;
    const row = value as Record<string, unknown>;
    if (typeof row.param === "string" && (row.code === "unsupported_value" || row.code === "unsupported_parameter")) {
      if (row.param === "temperature") evidence.push("Unsupported parameter: temperature");
      // Structured fields are one source; a diagnostic message can still
      // identify temperature when the gateway labels a different parameter.
    }
    if (Array.isArray(row.loc)) {
      if (row.loc.includes("temperature") && typeof row.msg === "string") message(`temperature: ${row.msg}`);
      return;
    }
    if (typeof row.message === "string") message(row.message);
    for (const key of ["error", "detail", "errors"]) if (row[key] !== undefined) visit(row[key], depth + 1);
  }
  try { visit(JSON.parse(raw), 0); }
  catch { message(raw); }
  return evidence;
}

function sentenceRefusesTemperature(text: string): boolean {
  for (const match of text.matchAll(FIELD_REFUSED_RE)) {
    if (/temperature/i.test(text.slice(Math.max(0, match.index - REFUSAL_NEAR_CHARS),
      match.index + match[0].length + REFUSAL_NEAR_CHARS))) return true;
  }
  return REQUEST_ARGUMENT_RE.test(text) || EXTRA_TEMPERATURE_RE.test(text);
}

/**
 * Whether a 400 body refuses `temperature` as a field. A body that names
 * the one allowed value is a different lesson (`parseAllowedTemperature`)
 * and reads as `false` here; so does a refusal that says nothing about
 * temperature near it, or a range error ("must be at most 1").
 */
export function parseTemperatureRefused(text: string): boolean {
  return temperatureEvidence(text).some(sentence => parseAllowedTemperature(sentence) === undefined && sentenceRefusesTemperature(sentence));
}

/**
 * What a failed send teaches about the model's temperature: the one value
 * it takes, that it takes none, or nothing (any other error).
 */
export type TemperatureLesson =
  | { readonly kind: "fixed"; readonly value: number }
  | { readonly kind: "forbidden" };

export function temperatureLessonFromError(
  err: unknown,
): TemperatureLesson | undefined {
  const classified = httpErrorClassification(err);
  if (classified !== undefined) return classified.temperature;
  if (!(err instanceof Error)) return undefined;
  const status = (err as { status?: unknown }).status;
  return temperatureLessonFromResponse(
    typeof status === "number" ? status : undefined,
    err.message,
  );
}

/**
 * The same lesson read off a raw answer (status and body text), for the
 * callers that hold a `Response` rather than a thrown error: the key
 * check and the contract probe (#1554).
 */
export function temperatureLessonFromResponse(
  status: number | undefined,
  text: string,
): TemperatureLesson | undefined {
  if (status !== 400) return undefined;
  for (const sentence of temperatureEvidence(text)) {
    const value = parseAllowedTemperature(sentence);
    if (value !== undefined) return { kind: "fixed", value };
    if (sentenceRefusesTemperature(sentence)) return { kind: "forbidden" };
  }
  return undefined;
}

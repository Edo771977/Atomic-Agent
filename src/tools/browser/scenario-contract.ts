/** #1691 first slice: bounded data, never a recorder, store, capability or replay engine. */
import { deceptiveDisplayText } from "../deceptive-display-text.js";
import type { PageActionInput } from "./browser-backend.js";

export const SCENARIO_CAPABILITY = Object.freeze({ available: false, record: false, replay: false, store: false, reason: "inert-contract" } as const);
export interface ScenarioTarget { role: string; name: string }
type WithoutRef<T> = T extends unknown ? Omit<T, "ref"> : never;
export type ScenarioAction = WithoutRef<Exclude<PageActionInput, { action: "upload" }>>;
type StepInfo = { url?: string; pageDigest?: string };
export type ScenarioStep = StepInfo & (
  { kind: "screen" } | { kind: "navigate"; url: string } | { kind: "search"; query: string; engine?: "google" | "duckduckgo" | "bing" } |
  ({ kind: "value"; target: ScenarioTarget & { role: "textbox" | "searchbox" | "spinbutton" | "combobox" }; timeoutMs?: number } &
    ({ value: string; param?: never } | { param: string; value?: never })) |
  { kind: "text"; text: string; timeoutMs?: number } |
  { kind: "check"; target: ScenarioTarget & { role: "checkbox" | "radio" | "switch" | "menuitemcheckbox" }; state: "checked" | "unchecked"; timeoutMs?: number } |
  { kind: "click"; target: ScenarioTarget; button?: "left" | "right" | "middle"; modifiers?: ("Alt" | "Control" | "Meta" | "Shift")[] } |
  { kind: "type"; target: ScenarioTarget; text?: string; param?: string; pressEnter?: boolean; clearFirst?: boolean } |
  { kind: "act"; action: ScenarioAction; target?: ScenarioTarget });
export interface ScenarioContract { version: 1; name: string; createdAt: string; params: ScenarioParameter[]; steps: ScenarioStep[] }
const alphabets = {
  digits: /^[0-9]+$/, alpha: /^[A-Za-z]+$/, alnum: /^[A-Za-z0-9]+$/, "alnum-dash": /^[A-Za-z0-9-]+$/,
};
type Lengths = { minLength?: number; maxLength?: number };
export type ScenarioParameter = { name: string; secret: boolean } & (
  { type?: undefined } | ({ type: "text" } & Lengths) |
  ({ type: "code"; charset: keyof typeof alphabets } & Lengths) |
  { type: "integer"; min?: number; max?: number } |
  { type: "decimal"; separator: "." | "," } |
  { type: "enum"; secret: false; values: readonly string[] }
);
export class ScenarioParameterError extends Error {
  constructor(reason: "private-value" | "cancelled" | "invalid" | "confidential") {
    super(reason === "private-value" ? "dati riservati" : reason === "confidential" ? "Cannot use this scenario because a list value matches confidential data. Ask the human to review the list." :
      reason === "cancelled" ? "Scenario input cancelled." :
      "Invalid parameter after three attempts. Ask the human to review the format.");
  }
}
export type ScenarioParameterPrompt = Readonly<ScenarioParameter & { invalid?: boolean }>;
type Row = Record<string, unknown>;
const object = (v: unknown): Row | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Row : null;
const keys = (v: Row, allowed: readonly string[]) => Object.keys(v).every(key => allowed.includes(key));
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && !v.includes("\0");
const optionalBool = (v: unknown) => v === undefined || typeof v === "boolean";
const integer = (v: unknown, max: number) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max;
function parameterFields(p: Row): boolean {
  const only = (...fields: string[]) => keys(p, ["name", "secret", "type", ...fields]);
  switch (p.type) {
    case undefined: return only();
    case "integer":
      return only("min", "max") && (p.min === undefined || Number.isSafeInteger(p.min)) &&
        (p.max === undefined || Number.isSafeInteger(p.max)) &&
        (p.min === undefined || p.max === undefined || Number(p.min) <= Number(p.max));
    case "decimal": return only("separator") && (p.separator === "." || p.separator === ",");
    case "code":
    case "text": {
      const code = p.type === "code";
      if (code && (typeof p.charset !== "string" || !Object.hasOwn(alphabets, p.charset))) return false;
      return only("minLength", "maxLength", ...(code ? ["charset"] : [])) &&
        (p.minLength === undefined || integer(p.minLength, 2000)) &&
        (p.maxLength === undefined || integer(p.maxLength, 2000)) &&
        Math.max(code ? 1 : 0, Number(p.minLength ?? 0)) <= Number(p.maxLength ?? 2000);
    }
    case "enum":
      return only("values") && p.secret === false && Array.isArray(p.values) &&
        p.values.length > 0 && p.values.length <= 50 && new Set(p.values).size === p.values.length &&
        p.values.every(v => text(v, 100) && v.length > 0 && !deceptiveDisplayText(v) && !/\p{Cs}/u.test(v));
    default: return false;
  }
}

/** Check the exact input. Conversion is only for comparing integer bounds. */
export function acceptsScenarioValue(p: ScenarioParameter, value: unknown): value is string {
  if (!text(value, 2000)) return false;
  switch (p.type) {
    case undefined: return true;
    case "integer": {
      const n = Number(value);
      return /^-?[0-9]+$/.test(value) && Number.isSafeInteger(n) &&
        (p.min === undefined || n >= p.min) && (p.max === undefined || n <= p.max);
    }
    case "decimal": return (p.separator === "." ? /^-?[0-9]+(?:\.[0-9]{1,6})?$/ : /^-?[0-9]+(?:,[0-9]{1,6})?$/).test(value);
    case "code":
    case "text": return value.length >= (p.minLength ?? 0) && value.length <= (p.maxLength ?? 2000) &&
      (p.type === "text" || alphabets[p.charset].test(value));
    case "enum": return p.values.includes(value);
  }
}

function url(value: unknown): boolean {
  if (!text(value, 4096) || !value) return false;
  try { const u = new URL(value); return !u.username && !u.password && (["http:", "https:"].includes(u.protocol) || u.protocol === "file:" && (!u.host || u.host === "localhost") || u.href === "about:blank"); }
  catch { return false; }
}
function target(value: unknown): boolean {
  const t = object(value); return !!t && keys(t, ["role", "name"]) && text(t.role, 80) && t.role.length > 0 && text(t.name, 500);
}
function action(value: unknown, hasTarget: boolean): boolean {
  const a = object(value); if (!a) return false;
  switch (a.action) {
    case "back": case "forward": return keys(a, ["action"]);
    case "hover": return hasTarget && keys(a, ["action"]);
    case "key": return keys(a, ["action", "key"]) && text(a.key, 80) && a.key.length > 0;
    case "select": return hasTarget && keys(a, ["action", "values"]) && Array.isArray(a.values) && a.values.length > 0 && a.values.length <= 100 && a.values.every(v => text(v, 2000));
    case "dialog": return keys(a, ["action", "accept", "text"]) && typeof a.accept === "boolean" && (a.text === undefined || text(a.text, 2000));
    case "wait":
      if (a.ms !== undefined) return keys(a, ["action", "ms"]) && integer(a.ms, 10000);
      return keys(a, ["action", "text", "state", "timeoutMs"]) && ["visible", "hidden"].includes(String(a.state)) && integer(a.timeoutMs, 30000) &&
        (a.text === undefined ? hasTarget : text(a.text, 2000) && a.text.length > 0);
    default: return false;
  }
}
// JSON previews escape line breaks. Validate each line separately and
// keep the original string, including the exact separators, for replay.
function fieldLiteral(value: unknown, target: ScenarioTarget): boolean {
  if (typeof value !== "string" || [...value].length > 200 || /\p{Cs}/u.test(value)) return false;
  if (!deceptiveDisplayText(value)) return true;
  return target.role === "textbox" && value.trim().length > 0 &&
    value.split(/\r?\n/).every(line => !deceptiveDisplayText(line));
}
function step(value: unknown, params: Set<string>, comparable: Set<string>): boolean {
  const s = object(value); if (!s || s.url !== undefined && !url(s.url) || s.pageDigest !== undefined && !text(s.pageDigest, 128)) return false;
  const base = ["kind", "url", "pageDigest"];
  switch (s.kind) {
    case "screen": return keys(s, ["kind"]);
    case "navigate": return keys(s, base) && url(s.url);
    case "search": return keys(s, [...base, "query", "engine"]) && text(s.query, 2000) && s.query.length > 0 && (s.engine === undefined || ["google", "duckduckgo", "bing"].includes(String(s.engine)));
    case "text": return keys(s, [...base, "text", "timeoutMs"]) &&
      typeof s.text === "string" && s.text.trim().length > 0 && [...s.text].length <= 200 &&
      !deceptiveDisplayText(s.text) && !/\p{Cs}/u.test(s.text) &&
      (s.timeoutMs === undefined || (integer(s.timeoutMs, 30000) && s.timeoutMs !== 0));
    case "value": return keys(s, [...base, "target", "value", "param", "timeoutMs"]) && target(s.target) &&
      ["textbox", "searchbox", "spinbutton", "combobox"].includes((s.target as ScenarioTarget).role) &&
      (s.timeoutMs === undefined || (integer(s.timeoutMs, 30000) && s.timeoutMs !== 0)) &&
      (s.param === undefined
        ? fieldLiteral(s.value, s.target as ScenarioTarget)
        : s.value === undefined && typeof s.param === "string" && comparable.has(s.param));
    case "check": return keys(s, [...base, "target", "state", "timeoutMs"]) && target(s.target) &&
      ["checkbox", "radio", "switch", "menuitemcheckbox"].includes((s.target as ScenarioTarget).role) &&
      (s.state === "checked" || s.state === "unchecked") &&
      (s.timeoutMs === undefined || (integer(s.timeoutMs, 30000) && s.timeoutMs !== 0));
    case "click": return keys(s, [...base, "target", "button", "modifiers"]) && target(s.target) &&
      (s.button === undefined || ["left", "right", "middle"].includes(String(s.button))) &&
      (s.modifiers === undefined || Array.isArray(s.modifiers) && s.modifiers.length <= 4 && s.modifiers.every(m => ["Alt", "Control", "Meta", "Shift"].includes(String(m))));
    case "type": return keys(s, [...base, "target", "text", "param", "pressEnter", "clearFirst"]) && target(s.target) && optionalBool(s.pressEnter) && optionalBool(s.clearFirst) &&
      (s.param === undefined ? text(s.text, 2000) : s.text === undefined && typeof s.param === "string" && params.has(s.param));
    case "act": return keys(s, [...base, "target", "action"]) && (s.target === undefined || target(s.target)) && action(s.action, s.target !== undefined);
    default: return false;
  }
}
function freeze(value: unknown): void { if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } }
export function parseScenarioContract(raw: string): Readonly<ScenarioContract> | null {
  if (typeof raw !== "string" || raw.length > 262144 || Buffer.byteLength(raw, "utf8") > 262144) return null;
  let value: unknown; try { value = JSON.parse(raw); } catch { return null; }
  const v = object(value);
  if (!v || !keys(v, ["version", "name", "createdAt", "params", "steps"]) || v.version !== 1 || typeof v.name !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(v.name) ||
      typeof v.createdAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.createdAt) || !Number.isFinite(Date.parse(v.createdAt)) || new Date(v.createdAt).toISOString() !== v.createdAt ||
      !Array.isArray(v.params) || v.params.length > 100 || !Array.isArray(v.steps) || v.steps.length > 200) return null;
  const params = new Set<string>(), comparable = new Set<string>();
  for (const value of v.params) {
    const p = object(value);
    if (!p || !parameterFields(p) || typeof p.name !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(p.name) || typeof p.secret !== "boolean" || params.has(p.name)) return null;
    params.add(p.name);
    if (p.type && !p.secret) comparable.add(p.name);
  }
  if (!v.steps.every(s => step(s, params, comparable))) return null;
  freeze(v); return v as unknown as Readonly<ScenarioContract>;
}

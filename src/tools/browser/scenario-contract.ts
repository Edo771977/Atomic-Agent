/** #1691 first slice: bounded data, never a recorder, store, capability or replay engine. */
import type { PageActionInput } from "./browser-backend.js";

export const SCENARIO_CAPABILITY = Object.freeze({ available: false, record: false, replay: false, store: false, reason: "inert-contract" } as const);
export interface ScenarioTarget { role: string; name: string }
type WithoutRef<T> = T extends unknown ? Omit<T, "ref"> : never;
export type ScenarioAction = WithoutRef<Exclude<PageActionInput, { action: "upload" }>>;
type StepInfo = { url?: string; pageDigest?: string };
export type ScenarioStep = StepInfo & (
  { kind: "screen" } | { kind: "navigate"; url: string } | { kind: "search"; query: string; engine?: "google" | "duckduckgo" | "bing" } |
  { kind: "check"; target: ScenarioTarget & { role: "checkbox" | "radio" | "switch" | "menuitemcheckbox" }; state: "checked" | "unchecked"; timeoutMs?: number } |
  { kind: "click"; target: ScenarioTarget; button?: "left" | "right" | "middle"; modifiers?: ("Alt" | "Control" | "Meta" | "Shift")[] } |
  { kind: "type"; target: ScenarioTarget; text?: string; param?: string; pressEnter?: boolean; clearFirst?: boolean } |
  { kind: "act"; action: ScenarioAction; target?: ScenarioTarget });
export interface ScenarioContract { version: 1; name: string; createdAt: string; params: { name: string; secret: boolean }[]; steps: ScenarioStep[] }
type Row = Record<string, unknown>;
const object = (v: unknown): Row | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Row : null;
const keys = (v: Row, allowed: readonly string[]) => Object.keys(v).every(key => allowed.includes(key));
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && !v.includes("\0");
const optionalBool = (v: unknown) => v === undefined || typeof v === "boolean";
const integer = (v: unknown, max: number) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max;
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
function step(value: unknown, params: Set<string>): boolean {
  const s = object(value); if (!s || s.url !== undefined && !url(s.url) || s.pageDigest !== undefined && !text(s.pageDigest, 128)) return false;
  const base = ["kind", "url", "pageDigest"];
  switch (s.kind) {
    case "screen": return keys(s, ["kind"]);
    case "navigate": return keys(s, base) && url(s.url);
    case "search": return keys(s, [...base, "query", "engine"]) && text(s.query, 2000) && s.query.length > 0 && (s.engine === undefined || ["google", "duckduckgo", "bing"].includes(String(s.engine)));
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
  const params = new Set<string>();
  for (const value of v.params) {
    const p = object(value);
    if (!p || !keys(p, ["name", "secret"]) || typeof p.name !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(p.name) || typeof p.secret !== "boolean" || params.has(p.name)) return null;
    params.add(p.name);
  }
  if (!v.steps.every(s => step(s, params))) return null;
  freeze(v); return v as unknown as Readonly<ScenarioContract>;
}

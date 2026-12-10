import { knownSecretsFromEnv, maskSecrets } from "../../../error-reporting/secret-detector.js";
/** #1680 first slice: data validation only. A snapshot grants no access or action. */
export const SCREEN_ELEMENTS_CAPABILITY = Object.freeze({ available: false, backend: false, permissionProbe: false, reason: "inert-contract" } as const);
export interface ScreenSnapshotOwner { sessionId: string; appId: string; generation: string }
export interface ScreenElementData {
  readonly path: readonly number[]; readonly role: string; readonly name: string; readonly value?: string;
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
  readonly actions: readonly string[]; readonly enabled: boolean;
}
export interface ScreenElementSnapshot extends ScreenSnapshotOwner { readonly version: 1; readonly elements: readonly ScreenElementData[] }
const object = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const fields = new Set(["path", "role", "name", "value", "x", "y", "width", "height", "actions", "enabled", "sensitive"]);
export function parseScreenElementSnapshot(raw: string, owner: ScreenSnapshotOwner): ScreenElementSnapshot | null {
  if (typeof raw !== "string" || raw.length > 65536 || Buffer.byteLength(raw, "utf8") > 65536) return null;
  let value: unknown; try { value = JSON.parse(raw); } catch { return null; }
  const v = object(value);
  if (!v || Object.keys(v).some(k => !["version", "sessionId", "appId", "generation", "elements"].includes(k)) || v.version !== 1 ||
      ![owner.sessionId, owner.appId, owner.generation].every(s => text(s, 200) && s.length > 0) ||
      v.sessionId !== owner.sessionId || v.appId !== owner.appId || v.generation !== owner.generation || !Array.isArray(v.elements) || v.elements.length > 200) return null;
  const elements: ScreenElementData[] = [];
  const secrets = knownSecretsFromEnv();
  for (const rawElement of v.elements) {
    const e = object(rawElement);
    if (!e || Object.keys(e).some(k => !fields.has(k)) || !Array.isArray(e.path) || e.path.length > 14 || !e.path.every(n => Number.isSafeInteger(n) && n >= 0) ||
        !text(e.role, 80) || !e.role || !text(e.name, 120) || e.value !== undefined && !text(e.value, 65536) ||
        ![e.x, e.y, e.width, e.height].every(n => typeof n === "number" && Number.isFinite(n)) || (e.width as number) <= 0 || (e.height as number) <= 0 ||
        !Array.isArray(e.actions) || e.actions.length > 16 || !e.actions.every(s => text(s, 64) && s.length > 0) ||
        typeof e.enabled !== "boolean" || e.sensitive !== undefined && typeof e.sensitive !== "boolean") return null;
    const value = typeof e.value === "string" && Array.from(e.value).length > 80 ? Array.from(e.value).slice(0, 77).join("") + "..." : e.value;
    const sensitive = e.sensitive === true || /secure|password/i.test(e.role) || typeof e.value === "string" && maskSecrets(e.value, secrets) !== e.value;
    const maskedName = maskSecrets(e.name, secrets);
    const name = maskedName.length <= 120 ? maskedName : "[redacted:screen-name]";
    elements.push(Object.freeze({ path: Object.freeze([...e.path] as number[]), role: e.role, name,
      ...(!sensitive && e.value !== undefined ? { value: value as string } : {}),
      x: e.x as number, y: e.y as number, width: e.width as number, height: e.height as number,
      actions: Object.freeze([...e.actions] as string[]), enabled: e.enabled }));
  }
  return Object.freeze({ version: 1, ...owner, elements: Object.freeze(elements) });
}

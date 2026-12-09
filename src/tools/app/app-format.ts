/** #2047 slice 1: pure versioned storage contract. No I/O, registration or renderer. */
import { isAbsolute, join, resolve } from "node:path";

export const APP_MAX_BYTES = 4 * 1024 * 1024;
export const APP_MANIFEST_MAX_BYTES = 16 * 1024;
export const APP_LIST_MAX = 500;
export interface AppManifest {
  version: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  bytes: number;
  entry: "index.html";
  sourceChatId?: string;
}
export function isAppId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
export function appPaths(stateDir: string, id: unknown) {
  if (!isAbsolute(stateDir) || !isAppId(id)) return null;
  const root = resolve(stateDir, "apps"), directory = join(root, id);
  return { root, directory, manifest: join(directory, "app.json"), page: join(directory, "index.html"), versions: join(directory, "versions") };
}
const fields = new Set(["version", "id", "name", "createdAt", "updatedAt", "bytes", "entry", "sourceChatId"]);
function iso(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return false;
  const at = Date.parse(value);
  return Number.isFinite(at) && new Date(at).toISOString() === value;
}
/** Closed projection; unknown versions/fields require an explicit future migration. */
export function parseAppManifest(raw: unknown, expectedId?: string): AppManifest | null {
  if (typeof raw !== "string" || raw.length > APP_MANIFEST_MAX_BYTES || Buffer.byteLength(raw, "utf8") > APP_MANIFEST_MAX_BYTES) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !fields.has(key)) || v.version !== 1 || !isAppId(v.id) || expectedId !== undefined && v.id !== expectedId ||
      v.entry !== "index.html" || !Number.isSafeInteger(v.bytes) || (v.bytes as number) < 0 || (v.bytes as number) > APP_MAX_BYTES ||
      typeof v.name !== "string" || !v.name.trim() || Array.from(v.name).length > 80 || /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(v.name) ||
      !iso(v.createdAt) || !iso(v.updatedAt) || v.createdAt > v.updatedAt ||
      v.sourceChatId !== undefined && (typeof v.sourceChatId !== "string" || !/^[\w:.-]{1,200}$/.test(v.sourceChatId))) return null;
  return { version: 1, id: v.id, name: v.name, createdAt: v.createdAt, updatedAt: v.updatedAt,
    bytes: v.bytes as number, entry: "index.html", ...(v.sourceChatId === undefined ? {} : { sourceChatId: v.sourceChatId as string }) };
}
export function serializeAppManifest(value: AppManifest): string {
  const checked = parseAppManifest(JSON.stringify(value));
  if (!checked) throw new Error("Invalid app manifest");
  return JSON.stringify(checked, null, 2) + "\n";
}
export function sortApps(apps: readonly AppManifest[]): AppManifest[] {
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  return [...apps].sort((a, b) => compare(b.updatedAt, a.updatedAt) || compare(a.id, b.id));
}

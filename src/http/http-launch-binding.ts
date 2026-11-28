import { readCoreProcessIdentityAsync, type CoreProcessIdentity } from "../local-llm/core/core-process-identity.js";

/** Public metadata only; the credential remains a digest in http-tokens.json. */
export interface HttpLaunchBinding {
  readonly pid: number;
  readonly pidStartTimeMs: number;
  readonly serverPid: number;
  readonly pidStartId?: string;
}

export function isHttpLaunchBinding(value: unknown): value is HttpLaunchBinding {
  if (!value || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  return Number.isSafeInteger(b.pid) && Number(b.pid) > 0 &&
    Number.isSafeInteger(b.serverPid) && Number(b.serverPid) > 0 &&
    typeof b.pidStartTimeMs === "number" && Number.isFinite(b.pidStartTimeMs) && b.pidStartTimeMs > 0 &&
    (b.pidStartId === undefined || typeof b.pidStartId === "string" && b.pidStartId.length > 0);
}

export function isLaunchPidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

export interface HttpLaunchMonitor {
  authorize(binding: HttpLaunchBinding): Promise<boolean>;
  isLive(binding: HttpLaunchBinding): boolean;
  retain(bindings: readonly HttpLaunchBinding[]): void;
}

/** One cache per listener. Initial identity fails closed; transient refresh failures
 * retain a verified live PID. A confirmed death/reuse is permanent for that binding. */
export function createHttpLaunchMonitor(deps: {
  now?: () => number;
  isAlive?: (pid: number) => boolean;
  readIdentity?: (pid: number) => Promise<CoreProcessIdentity>;
} = {}): HttpLaunchMonitor {
  const now = deps.now ?? (() => performance.now());
  const alive = deps.isAlive ?? isLaunchPidAlive;
  const read = deps.readIdentity ?? readCoreProcessIdentityAsync;
  type Entry = { verified: boolean; invalid: boolean; checked: number; pending?: Promise<void> };
  const entries = new Map<string, Entry>();
  const key = (b: HttpLaunchBinding): string => `${b.serverPid}:${b.pid}:${b.pidStartTimeMs}:${b.pidStartId ?? ""}`;
  const refresh = (b: HttpLaunchBinding, entry: Entry): Promise<void> => {
    entry.pending = Promise.resolve().then(() => read(b.pid)).then(identity => {
      const same = b.pidStartId !== undefined && identity.pidStartId !== undefined
        ? b.pidStartId === identity.pidStartId
        : identity.pidStartTimeMs === undefined ? undefined : Math.abs(b.pidStartTimeMs - identity.pidStartTimeMs) <= 1000;
      if (same === false) entry.invalid = true;
      if (same === true) entry.verified = true;
    }).catch(() => { /* keep verified live processes through temporary OS probe failures */ })
      .finally(() => { entry.checked = now(); entry.pending = undefined; });
    return entry.pending;
  };
  const isLive = (b: HttpLaunchBinding): boolean => {
    const entry = entries.get(key(b));
    if (!entry || b.serverPid !== process.pid || entry.invalid) return false;
    if (!alive(b.pid)) { entry.invalid = true; return false; }
    if (!entry.pending && now() - entry.checked >= 30_000) void refresh(b, entry);
    return entry.verified;
  };
  return {
    async authorize(b) {
      let entry = entries.get(key(b));
      if (b.serverPid !== process.pid) return false;
      if (!alive(b.pid)) { if (entry) entry.invalid = true; return false; }
      if (!entry) {
        entry = { verified: false, invalid: false, checked: now() };
        entries.set(key(b), entry);
        await refresh(b, entry);
      } else if (!entry.verified && entry.pending) await entry.pending;
      return isLive(b);
    },
    isLive,
    retain(bindings) {
      const keep = new Set(bindings.map(key));
      for (const id of entries.keys()) if (!keep.has(id)) entries.delete(id);
    },
  };
}

/** Independent of roles: future member routes never expand a launch credential. */
export const HTTP_LAUNCH_ROUTES: readonly string[] = [
  "GET /v1/models",
  "POST /v1/messages",
  "POST /v1/messages/count_tokens",
  "POST /v1/responses",
  "POST /v1/chat/completions",
  "POST /v1/chat/completions/{completion_id}/cancel",
];

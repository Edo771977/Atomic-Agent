import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";

const operations = new Set([
  "secret_read", "secret_write", "secret_delete", "secret_refresh",
  "approval_rule_write", "facts_save", "memory_restore", "local_fallback_write",
  "session_hook_trust",
] as const);
export type PersonaOperation = typeof operations extends Set<infer T> ? T : never;
/** Host-computed digests of identity, revision and complete review context; never secret values. */
export interface PersonaAction {
  operation: PersonaOperation;
  resource: string;
  revision: string;
  context: string;
  /** Complete, already masked text for the trusted presenter. */
  preview: string;
}
declare const receiptBrand: unique symbol;
export interface PersonaReceipt { readonly [receiptBrand]: true }
export interface PersonaConsentOptions {
  /** Trusted local input only. Never install from a tool, channel, HTTP or NDJSON callback. */
  present?: (action: Readonly<PersonaAction>, signal: AbortSignal) => Promise<"confirm" | "deny">;
  /** Host-only test seams, never derived from a caller's payload. */
  isOperator?: () => boolean;
  isInteractive?: () => boolean;
  now?: () => number;
}

function snapshot(value: unknown): Readonly<PersonaAction> | null {
  try {
    if (value === null || typeof value !== "object") return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = ["operation", "resource", "revision", "context", "preview"] as const;
    if (Reflect.ownKeys(value).length !== keys.length || keys.some(k => !descriptors[k] || !("value" in descriptors[k]!))) return null;
    const operation: unknown = descriptors.operation!.value;
    if (typeof operation !== "string" || !operations.has(operation as PersonaOperation)) return null;
    const fields = ["resource", "revision", "context"].map(k => descriptors[k]!.value as unknown);
    if (!fields.every(v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) return null;
    const preview: unknown = descriptors.preview!.value;
    if (typeof preview !== "string" || !preview.trim() || preview.length > 4096 ||
        Buffer.byteLength(preview, "utf8") > 4096 || /[\uD800-\uDFFF]/u.test(preview) ||
        /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(preview)) return null;
    return Object.freeze({ preview, operation: operation as PersonaOperation, resource: fields[0] as string,
      revision: fields[1] as string, context: fields[2] as string });
  } catch { return null; }
}
const key = (action: Readonly<PersonaAction>): string => JSON.stringify([action.operation, action.resource, action.revision, action.context,
  createHash("sha256").update(action.preview).digest("hex")]);

/** In-process primitive only. No public API, tool, environment token or ordinary approval integration. */
export function createPersonaConsentAuthority(options: PersonaConsentOptions = {}) {
  const isOperator = options.isOperator ?? (() => false);
  const isInteractive = options.isInteractive ?? (() => process.stdin.isTTY === true && process.stdout.isTTY === true);
  const now = options.now ?? (() => performance.now());
  const present = options.present;
  const issued = new WeakMap<object, { key: string; created: number; signal?: AbortSignal }>();
  let closed = false;
  let pending: AbortController | undefined;
  const available = (): boolean => {
    try { return !closed && isOperator() === true && isInteractive() === true; } catch { return false; }
  };
  const clock = (): number => { try { return now(); } catch { return NaN; } };

  async function request(value: unknown, signal?: AbortSignal): Promise<PersonaReceipt | null> {
    const action = snapshot(value);
    if (!action || !present || pending || signal?.aborted || !available() || !Number.isFinite(clock())) return null;
    const controller = new AbortController(); pending = controller;
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detachAbort: (() => void) | undefined;
    try {
      const cancelled = new Promise<"deny">((resolve) => {
        const deny = () => resolve("deny");
        controller.signal.addEventListener("abort", deny, { once: true });
        detachAbort = () => controller.signal.removeEventListener("abort", deny);
        if (controller.signal.aborted) deny();
        timer = setTimeout(abort, 120_000); timer.unref();
      });
      // Attach rejection handling immediately: a late rejected presenter never escapes to logs.
      const decision = await Promise.race([Promise.resolve(present(action, controller.signal)).catch(() => "deny"), cancelled]);
      if (decision !== "confirm" || controller.signal.aborted || !available()) return null;
      const created = clock(); if (!Number.isFinite(created)) return null;
      const receipt = Object.freeze(Object.create(null)) as PersonaReceipt;
      issued.set(receipt, { key: key(action), created, signal });
      return receipt;
    } catch { return null; }
    finally {
      if (timer !== undefined) clearTimeout(timer);
      detachAbort?.(); signal?.removeEventListener("abort", abort);
      controller.abort(); if (pending === controller) pending = undefined;
    }
  }
  function consume(receipt: unknown, value: unknown): boolean {
    if (receipt === null || typeof receipt !== "object") return false;
    const entry = issued.get(receipt); issued.delete(receipt);
    if (!entry || entry.signal?.aborted || !available()) return false;
    const action = snapshot(value); const time = clock();
    return action !== null && key(action) === entry.key && Number.isFinite(time) && time >= entry.created && time - entry.created < 30_000;
  }
  return Object.freeze({
    /** Keep this closure in the trusted local frontend; never pass it to delegated dispatch. */
    local: Object.freeze({ request, consume }),
    /** A bearer, actor name or copied receipt never elevates this interface. */
    delegated: Object.freeze({ request: async (_value?: unknown): Promise<null> => null,
      consume: (_receipt?: unknown, _value?: unknown): false => false }),
    close() { closed = true; pending?.abort(); },
  });
}

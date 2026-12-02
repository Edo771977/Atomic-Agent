import { AGENT_TOOL_CHILD_ENV } from "./command-env.js";
import { readProcessTable } from "./tool-process-identity.js";
import { findToolRunner } from "./tool-runner-registry.js";

declare const usageOperatorBrand: unique symbol;
/** Host-only process context. Shape, bearer tokens and model arguments cannot create one. */
export interface UsageOperatorContext { readonly [usageOperatorBrand]: true }
const admitted = new WeakMap<object, { pid: number; startTime: string }>();
const marked = (): boolean => Object.keys(process.env).some(name => name.toUpperCase() === AGENT_TOOL_CHILD_ENV);

/** Use the actual #351 discovery/containment checks; uncertain identity refuses. */
function operatorIdentity(): { pid: number; startTime: string } | undefined {
  try {
    // The marker remains a hard refusal, never positive proof of an operator.
    if (marked()) return undefined;
    const table = readProcessTable();
    const own = table.get(process.pid);
    if (!own?.startTime || own.pid !== process.pid || findToolRunner({ table, strictDiscovery: true })) return undefined;
    return { pid: own.pid, startTime: own.startTime };
  } catch { return undefined; }
}

/** Strict one-shot provenance check for operator-only CLI requests, before acquiring credentials. */
export function isVerifiedOperatorProcess(): boolean {
  return operatorIdentity() !== undefined;
}

/** Capture once per frontend lifetime. A refused admission remains refused. */
export function captureUsageOperatorContext(): UsageOperatorContext {
  const context = Object.freeze({}) as UsageOperatorContext;
  const identity = operatorIdentity();
  if (identity) admitted.set(context, identity);
  return context;
}

/** Recheck before every global history/config/projection read, including refresh. */
export function canReadGlobalUsage(context: unknown): boolean {
  if (context === null || typeof context !== "object") return false;
  const original = admitted.get(context);
  if (!original || original.pid !== process.pid) return false;
  const current = operatorIdentity();
  return current?.pid === original.pid && current.startTime === original.startTime;
}

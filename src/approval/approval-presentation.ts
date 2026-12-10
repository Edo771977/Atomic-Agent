/** Host-only, async-scoped presentation. Policy and execution retain the real target. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { ApprovalRequest } from "./approval-gate.js";
export interface ApprovalPresentation {
  captureMask: () => (text: string) => string;
  beginWait: () => () => void;
}
const scope = new AsyncLocalStorage<ApprovalPresentation>();
const masks = new WeakMap<object, (text: string) => string>();
export const withApprovalPresentation = <T>(presentation: ApprovalPresentation, run: () => T): T => scope.run(presentation, run);
export const currentApprovalPresentation = () => scope.getStore();
export function rememberApprovalPresentation(request: ApprovalRequest): void {
  const mask = scope.getStore()?.captureMask(); if (mask) masks.set(request, mask);
}
/** Copy all textual data, including future nested fields; never mutate the semantic request. */
export function redactApprovalValue<T>(value: T, mask: (text: string) => string): T {
  const seen = new WeakMap<object, object>();
  const visit = (item: unknown): unknown => {
    if (typeof item === "string") return mask(item);
    if (item === null || typeof item !== "object") return item;
    const previous = seen.get(item); if (previous) return previous;
    const copy: Record<PropertyKey, unknown> | unknown[] = Array.isArray(item) ? [] : Object.create(Object.getPrototypeOf(item)) as Record<PropertyKey, unknown>;
    seen.set(item, copy);
    for (const key of Reflect.ownKeys(item)) {
      const descriptor = Object.getOwnPropertyDescriptor(item, key)!;
      if ("value" in descriptor) descriptor.value = visit(descriptor.value);
      Object.defineProperty(copy, key, descriptor);
    }
    return copy;
  };
  return visit(value) as T;
}
export const approvalText = (request: object, text: string): string => masks.get(request)?.(text) ?? text;
export const hasApprovalPresentation = (request: object): boolean => masks.has(request);
export function exposedApprovalRequest(request: ApprovalRequest): ApprovalRequest {
  const mask = masks.get(request); if (!mask) return request;
  const exposed = redactApprovalValue(request, mask);
  // Opaque routing IDs and closed protocol enums are authority, not page text.
  return { ...exposed, approvalId: request.approvalId, sessionId: request.sessionId, category: request.category,
    ...(request.riskLevel !== undefined ? { riskLevel: request.riskLevel } : {}) };
}

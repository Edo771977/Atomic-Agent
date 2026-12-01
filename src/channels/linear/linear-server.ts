import { frameUntrustedText } from "../../tools/untrusted-tool-output.js";
import { mentionsAgent, stripAgentMention } from "./linear-mention.js";
import { checkLinearTimestamp, verifyLinearSignature, LINEAR_TIMESTAMP_TOLERANCE_MS } from "./linear-signature.js";

/** Pure admission only: no listener, credential lookup, session, turn or publication. */
export const LINEAR_MAX_BODY_BYTES = 512 * 1024;
export const LINEAR_EXTERNAL_SOURCE = "a signed Linear workspace webhook";

export interface LinearRequest {
  method: string | undefined;
  url: string | undefined;
  signature: string | undefined;
  /** Unauthenticated transport metadata; never used for identity or replay decisions. */
  delivery?: string;
  body: Buffer;
}
export interface LinearIngressOptions {
  binding: string;
  organizationId: string;
  ownerIds: readonly string[];
  handles: readonly string[];
  viewerId: string;
  onAssign?: boolean;
  capacity?: number;
  maxPerMinute?: number;
}
/** Ordinary untrusted data, NOT a capability to execute or publish. */
export interface LinearAdmittedEvent {
  organizationId: string;
  actorId: string;
  issueId: string;
  threadId: string | null;
  kind: "comment" | "assignment";
  outsideContentSource: typeof LINEAR_EXTERNAL_SOURCE;
  untrustedText: string;
}
export interface LinearAdmissionResult {
  status: number;
  event?: LinearAdmittedEvent;
  duplicate?: true;
  ignored?: true;
}
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const BINDING = /^[a-z][a-z0-9-]{0,31}$/;
const HANDLE = /^[a-z0-9._-]{1,64}$/;
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function id(value: unknown): value is string { return typeof value === "string" && ID.test(value); }
function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

/**
 * One bounded in-memory verifier for an operator-pinned binding.
 * Future runtime wiring must recheck authority and persist idempotency before
 * executing anything; this factory deliberately cannot perform those actions.
 */
export function createLinearIngress(options: LinearIngressOptions): {
  admit(request: LinearRequest, secret: string, nowMs: number): LinearAdmissionResult;
} {
  if (!BINDING.test(options.binding) || !id(options.organizationId) || !id(options.viewerId)
    || !Array.isArray(options.ownerIds) || options.ownerIds.length > 32 || !options.ownerIds.every(id)
    || !Array.isArray(options.handles) || options.handles.length === 0 || options.handles.length > 8
    || !options.handles.every(handle => typeof handle === "string" && HANDLE.test(handle))
    || (options.onAssign !== undefined && typeof options.onAssign !== "boolean")
    || !Number.isInteger(options.capacity ?? 512) || (options.capacity ?? 512) < 1 || (options.capacity ?? 512) > 4096
    || !Number.isInteger(options.maxPerMinute ?? 20) || (options.maxPerMinute ?? 20) < 1 || (options.maxPerMinute ?? 20) > 100) {
    throw new Error("invalid Linear ingress configuration");
  }
  const { binding, organizationId, viewerId, onAssign = false, capacity = 512, maxPerMinute = 20 } = options;
  const owners = new Set(options.ownerIds);
  const handles = [...options.handles];
  const seen = new Map<string, number>();
  let lastNow = -1;
  let windowStart = -1;
  let accepted = 0;
  return {
    admit(request, secret, nowMs) {
      if (request.url !== `/webhooks/${binding}`) return { status: 404 };
      if (request.method !== "POST") return { status: 405 };
      if (!Buffer.isBuffer(request.body)) return { status: 400 };
      if (request.body.length > LINEAR_MAX_BODY_BYTES) return { status: 413 };
      if (typeof secret !== "string" || secret.length < 16 || typeof request.signature !== "string"
        || !verifyLinearSignature(request.body, request.signature, secret).ok) return { status: 401 };
      let payload: Record<string, unknown> | null;
      try { payload = record(JSON.parse(request.body.toString("utf8"))); }
      catch { return { status: 400 }; }
      if (!payload) return { status: 400 };
      const timestamp = payload.webhookTimestamp;
      if (!Number.isSafeInteger(nowMs) || nowMs < 0 || typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) || timestamp < 0
        || !checkLinearTimestamp(timestamp, nowMs).ok) return { status: 401 };
      if (payload.organizationId !== organizationId) return { status: 403 };
      if (payload.type !== "Comment" && payload.type !== "Issue") return { status: 200, ignored: true };
      const data = record(payload.data);
      const actor = record(payload.actor);
      if (!data || !actor) return { status: 403 };
      if (payload.type === "Comment" && actor.id === viewerId && data.userId === viewerId) return { status: 200, ignored: true };
      if (actor.type !== "user" || !id(actor.id) || !owners.has(actor.id)) return { status: 403 };
      let event: LinearAdmittedEvent;
      let key: string;
      if (payload.type === "Comment") {
        if (actor.id !== data.userId || (data.botActor !== undefined && data.botActor !== null)) return { status: 403 };
        if (payload.action !== "create") return { status: 200, ignored: true };
        if (!id(data.id) || !id(data.issueId) || typeof data.body !== "string"
          || (data.parentId !== undefined && data.parentId !== null && !id(data.parentId))) return { status: 400 };
        // Decide and frame the same complete request; never authorize using a
        // mention outside the text that the prospective consumer would receive.
        if (data.body.length > 12_000) return { status: 413 };
        const body = data.body;
        const expandedIssue = record(data.issue);
        if (expandedIssue?.id !== undefined && expandedIssue.id !== data.issueId) return { status: 403 };
        if (!mentionsAgent(body, handles)) return { status: 200, ignored: true };
        key = JSON.stringify([organizationId, "comment", data.id]);
        const title = text(record(data.issue)?.title, 300);
        event = {
          organizationId, actorId: actor.id, issueId: data.issueId,
          threadId: typeof data.parentId === "string" ? data.parentId : data.id,
          kind: "comment", outsideContentSource: LINEAR_EXTERNAL_SOURCE,
          untrustedText: frameUntrustedText(`Issue: ${title}\nAuthor: ${text(actor.name, 128)}\n\n${stripAgentMention(body, handles)}`, LINEAR_EXTERNAL_SOURCE),
        };
      } else {
        const previous = record(payload.updatedFrom);
        if (!onAssign || payload.action !== "update" || data.assigneeId !== viewerId || !previous
          || !Object.hasOwn(previous, "assigneeId") || previous.assigneeId === viewerId) return { status: 200, ignored: true };
        if (!id(data.id) || (previous.assigneeId !== null && !id(previous.assigneeId))) return { status: 400 };
        key = JSON.stringify([organizationId, "assignment", data.id, timestamp]);
        event = {
          organizationId, actorId: actor.id, issueId: data.id, threadId: null,
          kind: "assignment", outsideContentSource: LINEAR_EXTERNAL_SOURCE,
          untrustedText: frameUntrustedText(`Issue: ${text(data.title, 300)}\n\n${text(data.description, 12_000)}`, LINEAR_EXTERNAL_SOURCE),
        };
      }
      // Freshness includes the final millisecond. Never evict a still-fresh
      // event to make room: changing unsigned metadata cannot admit it again.
      if (nowMs < lastNow) return { status: 503 };
      lastNow = nowMs;
      for (const [seenKey, expires] of seen) if (expires < nowMs) seen.delete(seenKey);
      if (seen.has(key)) return { status: 200, duplicate: true };
      if (windowStart < 0 || nowMs - windowStart >= 60_000) { windowStart = nowMs; accepted = 0; }
      if (seen.size >= capacity || accepted >= maxPerMinute) return { status: 429 };
      seen.set(key, timestamp + LINEAR_TIMESTAMP_TOLERANCE_MS);
      accepted++;
      return { status: 202, event };
    },
  };
}

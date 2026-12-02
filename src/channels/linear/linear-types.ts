/** Pure configuration helper retained from #1840; no credential lookup. */
export function readLinearMentions(options: Record<string, string | number | boolean>): string[] {
  const raw = typeof options.mention === "string" ? options.mention : "agent";
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const handle = part.trim().replace(/^@/, "").toLowerCase();
    if (/^[a-z0-9._-]{1,64}$/.test(handle) && !out.includes(handle)) out.push(handle);
  }
  return out.length > 0 ? out : ["agent"];
}

/** A Linear user or app as webhooks carry it. */
export interface LinearActor {
  id?: string;
  name?: string;
  /** `user`, `oauthClient`, `integration`. */
  type?: string;
}

/** `data` of a `Comment` event. Only the fields this channel reads. */
export interface LinearCommentData {
  id?: string;
  body?: string;
  issueId?: string;
  userId?: string;
  /** Set when the comment is a reply inside a thread. */
  parentId?: string | null;
  /** Set when an app (not a person) wrote it. */
  botActor?: unknown;
  issue?: { id?: string; identifier?: string; title?: string };
}

/** `data` of an `Issue` event. Only the fields this channel reads. */
export interface LinearIssueData {
  id?: string;
  identifier?: string;
  title?: string;
  description?: string | null;
  assigneeId?: string | null;
}

/** One webhook payload. */
export interface LinearWebhookPayload {
  /** `create`, `update`, `remove`. */
  action?: string;
  /** `Comment`, `Issue`, ... */
  type?: string;
  data?: unknown;
  /** Previous values of the fields an `update` changed. */
  updatedFrom?: Record<string, unknown>;
  actor?: LinearActor;
  url?: string;
  /** When Linear sent the delivery, ms since epoch. Checked for freshness. */
  webhookTimestamp?: number;
  webhookId?: string;
  organizationId?: string;
}

/** Where a reply goes: the issue, optionally the top-level comment of a thread. */
export interface LinearTarget {
  issueId: string;
  parentId?: string;
}

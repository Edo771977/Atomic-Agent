import { isPairedGrantOwner, samePostedGrantMessage, type CaptureChannelGrant } from "../approval-session-grants.js";
/**
 * Route approval requests raised by a Discord-originated turn back into
 * the Discord channel as a two-button prompt.
 *
 * Without this, `ApprovalRouter` falls through to the host handler —
 * the TUI dialog on the operator's machine. A turn driven from a phone
 * would then block on a prompt nobody is looking at until it times out.
 * The requester has to see the question, so the bridge posts it where
 * the turn came from.
 *
 * The bridge never approves anything on its own: every decision comes
 * from a button press by the paired owner, and an interaction from any
 * other account is ignored.
 */

import type {
  ApprovalGate,
  ApprovalRequest,
} from "../../approval/approval-gate.js";
import { describeAlwaysRule } from "../../approval/approval-rules.js";
import { formatRiskLine } from "../../approval/risk-review.js";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import {
  sessionGrantOffer,
  sessionGrantScope,
  sessionGrantSummary,
  type SessionGrantOffer,
} from "../approval-session-grants.js";
import type { DiscordApi } from "./discord-api.js";
import { buttonsFor, CUSTOM_ID_PREFIX } from "./discord-approval-buttons.js";
import { scrubDiscordError } from "./discord-channel-types.js";

export { buttonsFor } from "./discord-approval-buttons.js";

/** Said when a click names a request that is no longer waiting. */
const GONE = "This request already expired or was answered elsewhere.";

export interface DiscordInteractionEvent {
  id: string;
  token: string;
  channel_id?: string;
  message?: { id?: string };
  data?: { custom_id?: string };
  /** Guild interactions carry `member.user`; DM interactions carry `user`. */
  member?: { user?: { id?: string } };
  user?: { id?: string };
}

export interface DiscordApprovalBridgeDeps {
  api: DiscordApi;
  /** Resolves decisions; `canGrantAlways` decides the third button (ATO-1142). */
  approvals: Pick<ApprovalGate, "resolve"> &
    Partial<Pick<ApprovalGate, "canGrantAlways">>;
  logger: StructuredLogger;
  /** Snowflakes permitted to decide. Interactions from anyone else drop. */
  ownerUserIds: () => readonly string[];
}

interface Pending {
  approvalId: string;
  channelId: string;
  messageId: string | null;
  /** The "Allow always" label, when that button was posted (ATO-1142). */
  alwaysLabel?: string;
  /** The session grants whose buttons were posted (ATO-2509). */
  sessionGrants?: SessionGrantOffer;
  grantCurrent?: () => boolean;
}

export class DiscordApprovalBridge {
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly deps: DiscordApprovalBridgeDeps) {}

  /**
   * Handler to register with `ApprovalRouter.setForSession`. Synchronous
   * by contract — the router never awaits — so the post is fired off
   * and its failure handled inside.
   */
  handlerFor(channelId: string, captureGrant?: CaptureChannelGrant): (request: ApprovalRequest) => void {
    return (request) => {
      void this.post(request, channelId, captureGrant).catch((err) => {
        this.deps.logger.warn("discord: failed to post approval prompt", {
          error: scrubDiscordError(err),
        });
      });
    };
  }

  private async post(
    request: ApprovalRequest,
    channelId: string,
    captureGrant?: CaptureChannelGrant,
  ): Promise<void> {
    const alwaysLabel =
      this.deps.approvals.canGrantAlways?.(request) === true
        ? describeAlwaysRule(request)
        : undefined;
    // The same "this session" grants Telegram and the TUI offer (ATO-2509).
    const grantCurrent = request.question ? null : captureGrant?.(request);
    const sessionGrants = grantCurrent?.() ? sessionGrantOffer(request) : null;
    const messageId = await this.deps.api.sendMessage(
      channelId,
      formatPrompt(request),
      buttonsFor(request.approvalId, alwaysLabel, sessionGrants),
    );
    this.pending.set(request.approvalId, {
      approvalId: request.approvalId,
      channelId,
      messageId,
      ...(alwaysLabel !== undefined ? { alwaysLabel } : {}),
      ...(sessionGrants && grantCurrent ? { sessionGrants, grantCurrent } : {}),
    });
  }

  /**
   * Handle an INTERACTION_CREATE. Returns `true` when the interaction
   * belonged to this bridge (so the caller stops routing it).
   */
  async handleInteraction(event: DiscordInteractionEvent): Promise<boolean> {
    const customId = event.data?.custom_id;
    if (
      typeof customId !== "string" ||
      !customId.startsWith(CUSTOM_ID_PREFIX)
    ) {
      return false;
    }
    const actorId = event.member?.user?.id ?? event.user?.id;
    const owners = this.deps.ownerUserIds();
    if (!isPairedGrantOwner(owners, actorId)) {
      // Anyone in a shared guild can click a button. Only a paired
      // operator may decide whether a destructive tool runs — and
      // every owner is equally one, which is the whole point of the
      // list: an approval must not stall because the person who set
      // the bot up is asleep.
      this.deps.logger.warn("discord: ignoring approval click from non-owner", {
        actorId,
      });
      // The prompt stays for the owner: acknowledge, change nothing (ATO-2778).
      await this.leaveAsIs(event);
      return true;
    }

    const [, , verb, approvalId] = customId.split(":");
    const posted = this.pending.get(approvalId ?? "");
    // "Allow always" and a session grant count only where this bridge
    // posted that button: a crafted custom_id cannot save a rule or a
    // grant the prompt never offered.
    const always = verb === "always" && posted?.alwaysLabel !== undefined;
    const grantKind = verb === "session" ? "s" : verb === "shape" ? "a" : null;
    const sessionGrant =
      grantKind !== null && posted?.grantCurrent?.() && samePostedGrantMessage(posted.channelId, posted.messageId, event.channel_id, event.message?.id)
        ? sessionGrantScope(grantKind, posted.sessionGrants) : null;
    if ((verb === "always" && !always) || (grantKind !== null && sessionGrant === null)) {
      if (posted === undefined) {
        await this.ack(event, GONE);
        return true;
      }
      // Still waiting (ATO-2778): leave the prompt and its buttons as
      // they are, so Approve / Deny still work.
      this.deps.logger.warn("discord: ignoring an approval choice the prompt did not offer", { verb });
      await this.leaveAsIs(event);
      return true;
    }
    const approved = verb === "yes" || always || sessionGrant !== null;
    const settled = this.deps.approvals.resolve({
      approvalId: approvalId ?? "",
      approved,
      // A button carries no words of the user's, so a deny has no reason.
      ...(approved ? { reason: "approved from Discord" } : {}),
      ...(always ? { grant: "always" as const } : {}),
      ...(sessionGrant !== null ? { grant: sessionGrant } : {}),
    });
    this.pending.delete(approvalId ?? "");
    await this.ack(
      event,
      settled
        ? always
          ? `✅ Approved. Saved: ${posted?.alwaysLabel}.`
          : sessionGrant !== null && posted?.sessionGrants
            ? `✅ Approved for this session: ${escapeDiscordText(sessionGrantSummary(sessionGrant, posted.sessionGrants))}.`
            : approved
              ? "✅ Approved."
              : "🚫 Denied."
        : // The gate already settled -- timeout, cancel, or a decision
          // taken on another surface. Say so rather than implying the
          // click did something.
          GONE,
    );
    return true;
  }

  /** Drop any prompts still outstanding (channel stopping). */
  clear(): void {
    this.pending.clear();
  }

  private async ack(
    event: DiscordInteractionEvent,
    text: string,
  ): Promise<void> {
    try {
      await this.deps.api.updateInteraction(event.id, event.token, text);
    } catch (err) {
      this.deps.logger.warn("discord: failed to acknowledge interaction", {
        error: scrubDiscordError(err),
      });
    }
  }

  /** Acknowledge a click without touching its message (callback type 6). */
  private async leaveAsIs(event: DiscordInteractionEvent): Promise<void> {
    try {
      await this.deps.api.acknowledgeInteraction(event.id, event.token);
    } catch (err) {
      this.deps.logger.warn("discord: failed to acknowledge interaction", {
        error: scrubDiscordError(err),
      });
    }
  }
}

export function formatPrompt(request: ApprovalRequest): string {
  const lines = [
    `**Approval needed** — \`${request.tool}\` (${request.category})`,
    request.reason,
  ];
  // Smart approval's verdict (ATO-1268). The reason is the model's words,
  // so it is escaped: no markdown and no mention can come out of it.
  const riskLine = formatRiskLine(request);
  if (riskLine !== null) lines.push(escapeDiscordText(riskLine));
  if (request.preview) {
    // Fence the preview: a shell command full of backticks or
    // underscores would otherwise be mangled by Discord's markdown.
    const preview = request.preview.slice(0, 900).replace(/```/g, "``​`");
    lines.push("```", preview, "```");
  }
  if (request.affectedResources?.length) {
    lines.push(`Affects: ${request.affectedResources.slice(0, 5).join(", ")}`);
  }
  return lines.join("\n");
}

/**
 * `text` as literal Discord text: markdown characters are backslashed and
 * `@` gets a zero-width space after it, so `@everyone` or `<@123>` in a
 * model's words neither formats nor pings anyone.
 */
export function escapeDiscordText(text: string): string {
  return text
    .replace(/([\\*_~`|>#\[\]()<-])/g, "\\$1")
    .replace(/@/g, "@\u200b");
}

import { isOfflineNetwork } from "../../llm/offline-network.js";
import { channelSendWithheld } from "../channel-egress.js";
/**
 * Lifecycle orchestrator for the Discord remote-control channel.
 *
 * Owns the gateway connection, the owner allowlist, the approval
 * bridge, the single-instance lock, and the session pointer. Presents
 * the same `ChannelStatus` surface as the Telegram channel so the
 * runtime, the TUI and the Integrations hub treat both alike.
 */

import { bindChannelSessionGrant } from "../approval-grant-context.js";
import { gateApprovalHandler } from "../channel-egress.js";
import type { ApprovalGate } from "../../approval/approval-gate.js";
import type { ApprovalRouter } from "../../approval/approval-router.js";
import type { ChannelStatus } from "../../runtime/channel-status.js";
import type { Channel } from "../channel.js";
import type { AgentRuntime } from "../../runtime/bootstrap.js";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import {
  createAttachmentInbox,
  type AttachmentInbox,
} from "../attachments/inbox.js";
import { DiscordApi } from "./discord-api.js";
import {
  DiscordApprovalBridge,
  type DiscordInteractionEvent,
} from "./discord-approval-bridge.js";
import {
  DISCORD_INTENTS,
  resolveDiscordToken,
  scrubDiscordError,
} from "./discord-channel-types.js";
import { DiscordGateway } from "./discord-gateway.js";
import type { WebSocketLike } from "./discord-gateway-transport.js";

/** Outcome of `DiscordChannel.sendOwnerNotice`; a value, never a throw. */
export type DiscordOwnerNoticeDelivery =
  "sent" | "channel_not_up" | "not_paired" | "delivery_failed";
import {
  handleDiscordMessage,
  type DiscordMessageEvent,
} from "./discord-inbound-handler.js";
import type { DiscordLockfile } from "./discord-lockfile.js";
import {
  catchUpDiscordChannels,
  type DiscordCatchUpDeps,
} from "./discord-catch-up.js";
import {
  DiscordMessageCursor,
  type DiscordCursorEntry,
  type DiscordReplayBinding,
  compareSnowflakes,
  isSnowflake,
  RecentMessageIds,
  cursorPathFor,
} from "./discord-message-cursor.js";
import { DiscordSessionPointer } from "./discord-session-pointer.js";

/** Per-channel start points for a catch-up rerun. */
type CatchUpStart = NonNullable<DiscordCatchUpDeps["from"]>;

export interface DiscordChannelDeps {
  runtime: AgentRuntime;
  logger: StructuredLogger;
  approvals: ApprovalGate;
  approvalRouter: ApprovalRouter;
  enabled: boolean;
  ownerUserIds: readonly string[];
  sessionPointerPath: string;
  /** Where inbound files land: `<stateDir>/inbox/discord`. */
  inboxDir: string;
  lock: DiscordLockfile;
  /** Explicit token wins over the env — the test seam. */
  token?: string | null;
  onStatus?: (status: ChannelStatus) => void;
  /** Test seam handed through to the gateway. */
  createSocket?: (url: string) => WebSocketLike;
  apiBaseUrl?: string;
}

export class DiscordChannel implements Channel {
  /** `Channel.id` (ATO-1169); also the `ChannelStatus.channel` it emits. */
  readonly id = "discord";
  private currentState: ChannelStatus["state"] = "disabled";
  private error: string | null = null;
  private gateway: DiscordGateway | null = null;
  private bridge: DiscordApprovalBridge | null = null;
  /** The REST client of the running connection; `null` while stopped. */
  private api: DiscordApi | null = null;
  private botUserId: string | null = null;
  private botUsername: string | null = null;
  private ownerIds: readonly string[];
  /**
   * Live kill switch. `deps.enabled` is only the value at construction:
   * reading it in `start()` meant an operator who switched the channel
   * on from the Integrations hub got a silent `disabled` until the next
   * launch, because the boot-time `false` outlived the config write.
   */
  private enabled: boolean;
  private lockHeld = false;
  private readonly inflight = new Map<string, AbortController>();
  private readonly pointer: DiscordSessionPointer;
  /** Last processed message per channel, for catch-up (ATO-2248). */
  private readonly cursor: DiscordMessageCursor;
  private readonly handled = new RecentMessageIds();
  private catchingUp: Promise<unknown> | null = null;
  /**
   * A READY arrived during a run: the cursor as it was at that READY,
   * read from once more after the run. Live messages meanwhile move the
   * cursor past the gap, so the rerun must not start from the cursor.
   */
  private catchUpFrom: { api: DiscordApi; entries: CatchUpStart } | null = null;
  private readonly inbox: AttachmentInbox;
  /**
   * `sessionId -> approval binding`. One per channel that is (or recently
   * was) talking to the bot: with per-channel sessions several channels
   * can run turns at once and each needs its buttons in its own channel.
   * Dropped on `/new`, `/switch`, and `stop()`.
   */
  private readonly approvalBindings = new Map<
    string,
    { channelId: string; owners: readonly string[]; unsubscribe: () => void }
  >();

  constructor(private readonly deps: DiscordChannelDeps) {
    // Copied, not aliased: the caller hands us `config.discord.ownerUserIds`
    // and the allowlist must not change under the gateway because
    // something else edited that array.
    this.ownerIds = [...deps.ownerUserIds];
    this.enabled = deps.enabled;
    this.pointer = new DiscordSessionPointer(deps.sessionPointerPath);
    this.cursor = new DiscordMessageCursor(
      cursorPathFor(deps.sessionPointerPath),
    );
    this.inbox = createAttachmentInbox({ dir: deps.inboxDir });
  }

  /** Same accessor name as `TelegramChannel.state()`. */
  state(): ChannelStatus["state"] {
    return this.currentState;
  }

  lastError(): string | null {
    return this.error;
  }

  getOwnerUserIds(): readonly string[] {
    return this.ownerIds;
  }

  /** Whether a bot token resolves right now (explicit dep or env). */
  hasToken(): boolean {
    return resolveDiscordToken(this.deps.token) !== null;
  }

  getBotIdentity(): { id: string; username: string | null } | null {
    return this.botUserId
      ? { id: this.botUserId, username: this.botUsername }
      : null;
  }

  /**
   * Connect, unless the channel is switched off or has no token.
   *
   * "No token" is `disabled`, not `down`: an unconfigured integration
   * is a resting state, and reporting it as a failure would train the
   * operator to ignore a red badge that is usually meaningless.
   */
  async start(): Promise<void> {
    const token = resolveDiscordToken(this.deps.token);
    if (isOfflineNetwork() || !this.enabled || token === null) {
      this.setState("disabled");
      return;
    }
    this.setState("starting");
    try {
      this.deps.lock.acquire();
      this.lockHeld = true;
    } catch (err) {
      this.fail(scrubDiscordError(err));
      return;
    }

    const api = new DiscordApi({
      token,
      ...(this.deps.apiBaseUrl === undefined
        ? {}
        : { baseUrl: this.deps.apiBaseUrl }),
    });
    try {
      const me = await api.currentUser();
      this.botUserId = me.id;
      this.botUsername = me.username;
    } catch (err) {
      this.releaseLock();
      this.fail(scrubDiscordError(err));
      return;
    }

    this.api = api;
    this.bridge = new DiscordApprovalBridge({
      api,
      approvals: this.deps.approvals,
      logger: this.deps.logger,
      ownerUserIds: () => this.ownerIds,
    });

    this.gateway = new DiscordGateway({
      token,
      intents: DISCORD_INTENTS,
      gatewayUrl: () => api.gatewayUrl(),
      logger: {
        info: (m, c) => this.deps.logger.info(m, c),
        warn: (m, c) => this.deps.logger.warn(m, c),
      },
      onReady: () => this.setState("up"),
      onClosed: (reason, fatal) => {
        if (fatal) this.fail(reason);
      },
      onDispatch: (type, data) => {
        void this.onDispatch(type, data, api);
      },
      ...(this.deps.createSocket === undefined
        ? {}
        : { createSocket: this.deps.createSocket }),
    });
    if (isOfflineNetwork()) { await this.stop(); return; }
    this.gateway.start();
  }

  private async onDispatch(
    type: string,
    data: unknown,
    api: DiscordApi,
  ): Promise<void> {
    if (isOfflineNetwork() || this.api !== api) return;
    if (type === "INTERACTION_CREATE") {
      await this.bridge?.handleInteraction(data as DiscordInteractionEvent);
      return;
    }
    if (type === "READY") {
      this.startCatchUp(api);
      return;
    }
    if (type !== "MESSAGE_CREATE" || this.botUserId === null) return;
    // Logged before any drop decision: when a bot "does not answer",
    // the first thing to establish is whether the message reached us at
    // all (gateway/intents) or was deliberately ignored (not addressed,
    // not the owner). Without this the two are indistinguishable.
    const msg = data as DiscordMessageEvent;
    this.deps.logger.info("discord: message received", {
      channelId: msg.channel_id,
      authorId: msg.author?.id,
      isDm: msg.guild_id === undefined,
      mentionsBot: msg.mentions?.some((m) => m.id === this.botUserId) === true,
      attachments: msg.attachments?.length ?? 0,
    });
    await this.deliver(msg, api);
  }

  /**
   * A fresh gateway session (restart, or a drop that could not be
   * resumed) missed whatever was sent meanwhile: read it back. One run
   * at a time; a READY during a run snapshots the cursor and starts one
   * more run from that snapshot when this one ends, so the gap before
   * that READY is read even after live messages moved the cursor.
   */
  private startCatchUp(api: DiscordApi): void {
    if (this.botUserId === null) return;
    if (this.catchingUp) {
      // The first READY of a run wins: its cursor is the oldest.
      if (this.catchUpFrom?.api !== api) this.catchUpFrom = { api, entries: this.cursor.entries() };
      return;
    }
    this.startCatchUpFrom(api, undefined);
  }

  private startCatchUpFrom(
    api: DiscordApi,
    from: CatchUpStart | undefined,
  ): void {
    if (isOfflineNetwork() || this.api !== api) return;
    const owners = this.ownerIds;
    const starts = from ?? this.cursor.entries();
    const candidates = new Map(starts.map(item => [item.channelId, item.entry]));
    const allowed = (id: string, entry: DiscordCursorEntry) => {
      const expected = entry.binding;
      if (!expected || entry.guildId || !isSnowflake(id) || isOfflineNetwork()
        || this.api !== api || this.ownerIds !== owners || this.currentState !== "up") return false;
      const current = this.cursor.get(id)?.binding;
      if (!current || current.ownerId !== expected.ownerId || current.botId !== expected.botId
        || current.birthId !== expected.birthId || current.sessionId !== expected.sessionId) return false;
      const active = this.dmBinding(id, expected.ownerId);
      return active !== null && active.birthId === expected.birthId && active.sessionId === expected.sessionId && active.botId === expected.botId;
    };
    this.catchingUp = catchUpDiscordChannels({
      api: { listMessagesAfter: (id, after, limit) => api.listMessagesAfter(id, after, limit, () => allowed(id, candidates.get(id)!)) },
      cursor: this.cursor, from: starts, allowed,
      verifyRecipient: (id, entry) => api.isOwnerDm(id, entry.binding!.ownerId, () => allowed(id, entry)),
      logger: this.deps.logger,
      deliver: async event => {
        const entry = candidates.get(event.channel_id);
        if (!entry || event.author?.id !== entry.binding?.ownerId) return;
        await this.deliver(event, api, () => allowed(event.channel_id, entry));
      },
    })
      .catch((err) => {
        this.deps.logger.warn("discord: catch-up failed", {
          error: scrubDiscordError(err),
        });
      })
      .finally(() => {
        this.catchingUp = null;
        const from = this.catchUpFrom;
        this.catchUpFrom = null;
        if (
          from !== null && this.api === from.api && !isOfflineNetwork() &&
          this.botUserId !== null &&
          this.currentState !== "stopping" &&
          this.currentState !== "disabled"
        ) {
          this.startCatchUpFrom(from.api, from.entries);
        }
      });
  }

  private dmBinding(channelId: string, ownerId: string): DiscordReplayBinding | null {
    if (!isSnowflake(channelId) || !isSnowflake(ownerId) || !this.ownerIds.includes(ownerId) || !this.botUserId) return null;
    const pointer = this.pointer.get(channelId);
    if (!pointer.current || !pointer.dmBirthId) return null;
    const store = this.deps.runtime.sessionStore;
    if (typeof store.loadHeadlessResume !== "function" || typeof this.deps.runtime.channelSendRefusal !== "function") return null;
    const session = store.loadHeadlessResume(pointer.current);
    const origin = session?.metadata.discordChat as { ownerId?: string; botId?: string; channelId?: string; guildId?: string } | undefined;
    if (!session || session.incognito || session.birthId !== pointer.dmBirthId || origin?.ownerId !== ownerId
      || origin.botId !== this.botUserId || origin.channelId !== channelId || origin.guildId !== undefined
      || channelSendWithheld(this.deps.runtime, session.id)()) return null;
    return { ownerId, botId: this.botUserId, sessionId: session.id, birthId: session.birthId };
  }

  /** The one inbound path, shared by live events and the catch-up. */
  private async deliver(
    msg: DiscordMessageEvent,
    api: DiscordApi,
    replayAllowed?: () => boolean,
  ): Promise<void> {
    if (isOfflineNetwork() || this.api !== api || this.botUserId === null || replayAllowed?.() === false) return;
    const trackedAuthor = !msg.guild_id && !msg.author?.bot && msg.author?.id && this.ownerIds.includes(msg.author.id);
    const stored = trackedAuthor ? this.cursor.get(msg.channel_id) : undefined;
    if (!replayAllowed && stored?.binding && isSnowflake(msg.id) && compareSnowflakes(msg.id, stored.lastMessageId) <= 0) return;
    // A catch-up still walking its list must not start turns after stop().
    if (this.currentState === "stopping" || this.currentState === "disabled") {
      return;
    }
    // Seen live and in a backfill, or replayed by the gateway: once.
    if (typeof msg.id === "string" && !this.handled.claim(msg.id)) return;
    if (replayAllowed) {
      if (!stored?.binding || !this.cursor.claimDelivery(msg.channel_id, msg.id, stored.binding)) return;
    } else if (stored?.binding && !msg.guild_id && msg.author?.id === stored.binding.ownerId
      && this.dmBinding(msg.channel_id, msg.author.id)?.birthId === stored.binding.birthId) {
      // A tracked live turn and its later replay share one durable reservation.
      if (!this.cursor.claimDelivery(msg.channel_id, msg.id, stored.binding)) return;
    }
    const owners = this.ownerIds;
    const bridge = this.bridge;
    let accepted = false;
    await handleDiscordMessage(msg, {
      runtime: this.deps.runtime,
      api,
      sessionPointer: this.pointer,
      logger: this.deps.logger,
      ownerUserIds: owners,
      botUserId: this.botUserId,
      inflight: this.inflight,
      inbox: this.inbox,
      replayAllowed,
      onAccepted: () => { accepted = true; },
      ensureApprovalSession: (sessionId, channelId) => {
        if (this.bridge === bridge && this.ownerIds === owners) this.bindApprovals(sessionId, channelId);
      },
      releaseApprovalSession: (sessionId) => {
        this.releaseApprovals(sessionId);
      },
    });
    if (accepted && !replayAllowed && !isOfflineNetwork() && this.api === api && this.ownerIds === owners
        && !msg.guild_id && msg.author?.id) {
      const binding = this.dmBinding(msg.channel_id, msg.author.id);
      if (binding) this.cursor.advance(msg.channel_id, msg.id, undefined, binding);
    }
  }

  /**
   * Point the approval router at `channelId` for `sessionId`.
   * Idempotent: re-binding the same pair is a no-op; a session that
   * moved to another channel via `/switch` is re-pointed so its prompts
   * follow the conversation.
   */
  private bindApprovals(sessionId: string, channelId: string): void {
    const existing = this.approvalBindings.get(sessionId);
    if (existing?.channelId === channelId && existing.owners === this.ownerIds) return;
    existing?.unsubscribe();
    this.approvalBindings.delete(sessionId);
    // A channel has exactly one current session, so any other session
    // still bound to this channel is stale and would leak.
    for (const [otherId, binding] of this.approvalBindings) {
      if (binding.channelId === channelId) {
        binding.unsubscribe();
        this.approvalBindings.delete(otherId);
      }
    }
    if (!this.bridge) return;
    // A restricted session's prompt goes without its details (issue #33).
    const owners = this.ownerIds;
    const bridge = this.bridge;
    const handler = bridge.handlerFor(channelId, bindChannelSessionGrant(
      this.deps.runtime, this.deps.approvals, sessionId,
      () => owners.length > 0 && this.bridge === bridge && this.ownerIds === owners
        && this.pointer.get(channelId).current === sessionId
        && this.approvalBindings.get(sessionId)?.unsubscribe === unsubscribe,
    ));
    const unsubscribe: () => void = this.deps.approvalRouter.setForSession(
      sessionId, gateApprovalHandler(this.deps.runtime, sessionId, handler),
    );
    this.approvalBindings.set(sessionId, { channelId, owners, unsubscribe });
  }

  /** Drop the binding for a session no channel talks to anymore. */
  private releaseApprovals(sessionId: string): void {
    const existing = this.approvalBindings.get(sessionId);
    if (!existing) return;
    existing.unsubscribe();
    this.approvalBindings.delete(sessionId);
  }

  async stop(): Promise<void> {
    if (this.currentState === "disabled") return;
    this.setState("stopping");
    this.catchUpFrom = null;
    // Abort in-flight turns first: a turn that finishes after the
    // socket is gone would post into a channel we can no longer reach.
    for (const controller of this.inflight.values()) controller.abort();
    this.inflight.clear();
    for (const binding of this.approvalBindings.values()) binding.unsubscribe();
    this.approvalBindings.clear();
    this.bridge?.clear();
    await this.gateway?.stop();
    this.gateway = null;
    this.api = null;
    this.releaseLock();
    this.setState("disabled");
  }

  /**
   * One plain notice from the agent to the owner who set the bot up (the
   * first allowlist entry, as the download ping uses), by DM. Only while
   * the connection is up; never queues and never throws.
   */
  async sendOwnerNotice(text: string): Promise<DiscordOwnerNoticeDelivery> {
    const api = this.api;
    if (this.currentState !== "up" || api === null) return "channel_not_up";
    const ownerId = this.ownerIds[0];
    if (ownerId === undefined) return "not_paired";
    try {
      await api.sendMessage(await api.createDmChannel(ownerId), text);
      return "sent";
    } catch (err) {
      this.deps.logger.warn("discord: owner notice not delivered", {
        error: scrubDiscordError(err),
      });
      return "delivery_failed";
    }
  }

  /**
   * Swap the owner allowlist on the live channel.
   *
   * The gateway and the approval bridge both read it through a getter,
   * so a change lands on the very next message — no restart, and no
   * window in which a removed owner can still drive the agent.
   */
  setOwnerUserIds(ownerUserIds: readonly string[]): void {
    if (ownerUserIds.length === this.ownerIds.length && ownerUserIds.every((id, i) => this.ownerIds[i] === id)) return;
    this.ownerIds = [...ownerUserIds];
  }

  /**
   * Flip the kill switch and reconcile the lifecycle, the way
   * `TelegramChannel.setEnabled` does. Persisting `discord.enabled`
   * is the caller's job -- the hub already writes config -- but the
   * running channel has to be told, or the switch does nothing until
   * the next launch.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled;
    if (!enabled) {
      await this.stop();
      return;
    }
    // `start()` has no already-running guard of its own, and a second
    // gateway on one token would receive every event twice.
    if (this.currentState === "up" || this.currentState === "starting") return;
    // A `down` channel still holds a half-built gateway and possibly
    // the lock; tear it down before rebuilding.
    if (this.currentState !== "disabled") await this.stop();
    await this.start();
  }

  private releaseLock(): void {
    if (!this.lockHeld) return;
    this.deps.lock.release();
    this.lockHeld = false;
  }

  private fail(message: string): void {
    this.error = message;
    this.setState("down");
  }

  private setState(next: ChannelStatus["state"]): void {
    if (this.currentState === next) return;
    this.currentState = next;
    if (next !== "down") this.error = null;
    this.deps.onStatus?.({
      channel: "discord",
      state: next,
      ...(this.error ? { lastError: this.error } : {}),
    });
  }
}

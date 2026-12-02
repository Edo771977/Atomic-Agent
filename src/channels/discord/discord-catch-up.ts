/**
 * Catch up on Discord messages missed while the agent was offline
 * (ATO-2248). Runs on every gateway READY, that is after a restart or
 * after a drop Discord would not let us RESUME (a resumed session gets
 * its missed events replayed by Discord itself).
 *
 * For every channel that has a cursor, read history after the cursor
 * through REST in pages of 100, oldest first, and hand each message to
 * the same inbound path a live MESSAGE_CREATE takes, one at a time, so
 * the owner gate, the mention rule and the bot/self filter apply
 * unchanged and turns run in the order they were sent. Bounded by an
 * age limit and two counts so a week away cannot start a hundred turns.
 *
 * Precedent: pi's Discord plugin (cursor per channel, history in pages
 * of 100 on a new gateway session) and OpenClaw's WhatsApp channel,
 * which answers messages sent while it was offline.
 */

import { isOfflineNetwork } from "../../llm/offline-network.js";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import { DiscordApiError, type DiscordApi } from "./discord-api.js";
import { scrubDiscordError } from "./discord-channel-types.js";
import type { DiscordMessageEvent } from "./discord-inbound-handler.js";
import {
  type DiscordCursorEntry,
  compareSnowflakes,
  isSnowflake,
  snowflakeAtMs,
  snowflakeTimeMs,
  type DiscordMessageCursor,
} from "./discord-message-cursor.js";

/** Messages older than this are never backfilled. */
export const CATCH_UP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** REST pages read per channel (100 messages each). */
export const CATCH_UP_MAX_PAGES = 5;
/** Missed messages handed to the inbound path per channel. */
export const CATCH_UP_MAX_DELIVERED = 20;

export interface DiscordCatchUpDeps {
  api: Pick<DiscordApi, "listMessagesAfter">;
  allowed?: (channelId: string, entry: DiscordCursorEntry) => boolean;
  verifyRecipient?: (channelId: string, entry: DiscordCursorEntry) => Promise<boolean>;
  cursor: DiscordMessageCursor;
  /**
   * Where to start reading, per channel. Defaults to the cursor as it
   * stands now. A rerun for a READY that came during an earlier run
   * passes the cursor as it was at that READY: live messages since then
   * moved the cursor past the gap that READY left.
   */
  from?: Array<{ channelId: string; entry: DiscordCursorEntry }>;
  /** The live inbound path; resolves when the message is handled. */
  deliver: (event: DiscordMessageEvent) => Promise<void>;
  logger: Pick<StructuredLogger, "info" | "warn">;
  now?: () => number;
  maxAgeMs?: number;
  maxPages?: number;
  maxDelivered?: number;
}

export interface DiscordCatchUpResult {
  channels: number;
  delivered: number;
}

/** Catch up every known channel in parallel; never throws. */
export async function catchUpDiscordChannels(
  deps: DiscordCatchUpDeps,
): Promise<DiscordCatchUpResult> {
  if (isOfflineNetwork()) return { channels: 0, delivered: 0 };
  const known = (deps.from ?? deps.cursor.entries()).filter(({ channelId, entry }) => deps.allowed?.(channelId, entry) !== false)
    .sort((a, b) => (b.entry.updatedAt ?? 0) - (a.entry.updatedAt ?? 0)).slice(0, 8);
  let delivered = 0;
  for (const { channelId, entry } of known) {
    if (isOfflineNetwork()) break;
    if (deps.allowed?.(channelId, entry) === false) continue;
    try {
      if (deps.verifyRecipient && !await deps.verifyRecipient(channelId, entry)) continue;
      delivered += await catchUpChannel(channelId, entry, deps);
    } catch { deps.logger.warn("discord: catch-up unavailable"); }
  }
  if (delivered > 0) {
    deps.logger.info("discord: caught up on missed messages", {
      channels: known.length,
      delivered,
    });
  }
  return { channels: known.length, delivered };
}

async function catchUpChannel(
  channelId: string,
  entry: DiscordCursorEntry,
  deps: DiscordCatchUpDeps,
): Promise<number> {
  const { lastMessageId: cursorId, guildId } = entry;
  const allowed = () => !isOfflineNetwork() && deps.allowed?.(channelId, entry) !== false;
  const now = (deps.now ?? Date.now)();
  const oldest = now - (deps.maxAgeMs ?? CATCH_UP_MAX_AGE_MS);
  const ageFloor = snowflakeAtMs(oldest);
  // Start at whichever is newer: the cursor, or the age limit. A cursor
  // from last month would otherwise page through a month of history.
  let after =
    compareSnowflakes(cursorId, ageFloor) >= 0 ? cursorId : ageFloor;
  const pending: DiscordMessageEvent[] = [];
  let newest: string | null = null;
  try {
    for (let page = 0; page < (deps.maxPages ?? CATCH_UP_MAX_PAGES); page++) {
      if (!allowed()) return 0;
      const batch = (await deps.api.listMessagesAfter(channelId, after, 100))
        .slice(0, 100).map((raw) => toEvent(raw, channelId, guildId))
        .filter((e): e is DiscordMessageEvent => e !== null)
        .sort((a, b) => compareSnowflakes(a.id, b.id));
      if (batch.length === 0) break;
      for (const event of batch) {
        if (compareSnowflakes(event.id, cursorId) <= 0) continue;
        if (snowflakeTimeMs(event.id) < oldest) continue;
        pending.push(event);
      }
      newest = batch[batch.length - 1]!.id;
      after = newest;
      if (batch.length < 100) break;
    }
  } catch (err) {
    deps.logger.warn("discord: catch-up history read failed", {
      channelId,
      error: scrubDiscordError(err),
    });
    // The channel is gone or the bot lost access: stop asking.
    if (
      err instanceof DiscordApiError &&
      (err.status === 403 || err.status === 404)
    ) {
      deps.cursor.forget(channelId);
      return 0;
    }
  }

  const limit = deps.maxDelivered ?? CATCH_UP_MAX_DELIVERED;
  // Keep the newest when over the cap: what was asked last matters most.
  const toDeliver = pending.slice(Math.max(0, pending.length - limit));
  if (pending.length > toDeliver.length) {
    deps.logger.warn("discord: catch-up skipped older missed messages", {
      channelId,
      skipped: pending.length - toDeliver.length,
    });
  }
  for (const event of toDeliver) {
    // Advance first: a crash in the middle of a turn must not run that
    // turn a second time on the next start.
    if (!allowed() || !deps.cursor.advance(channelId, event.id, guildId)) return 0;
    try {
      await deps.deliver(event);
    } catch (err) {
      deps.logger.warn("discord: catch-up delivery failed", {
        channelId,
        error: scrubDiscordError(err),
      });
    }
  }
  // Past everything read, not just what was delivered, so the next
  // catch-up does not page through the same bot replies again.
  if (newest !== null && allowed()) deps.cursor.advance(channelId, newest, guildId);
  return toDeliver.length;
}

/**
 * A REST message as the inbound event the gateway would have sent.
 * REST omits `guild_id`, so the cursor's copy is put back: without it
 * a guild message would be treated as a DM and skip the mention rule.
 */
function toEvent(
  raw: Record<string, unknown>,
  channelId: string,
  guildId: string | undefined,
): DiscordMessageEvent | null {
  if (!isSnowflake(raw.id) || (raw.channel_id !== undefined && raw.channel_id !== channelId)
      || (raw.guild_id !== undefined && raw.guild_id !== guildId) || typeof raw.content !== "string"
      || Buffer.byteLength(raw.content) > 8000) return null;
  if ((raw.type !== undefined && raw.type !== 0 && raw.type !== 19) || raw.webhook_id || raw.application_id
      || (raw.attachments !== undefined && (!Array.isArray(raw.attachments) || raw.attachments.length > 0))) return null;
  const author = raw.author as { id?: unknown; bot?: unknown } | undefined;
  if (!author || typeof author.id !== "string") return null;
  return { id: raw.id, channel_id: channelId, content: raw.content,
    author: { id: author.id, bot: author.bot === true },
    mentions: Array.isArray(raw.mentions) ? raw.mentions.slice(0, 100).flatMap(m =>
      m && typeof m.id === "string" ? [{ id: m.id }] : []) : [],
    ...(guildId === undefined ? {} : { guild_id: guildId }) };
}

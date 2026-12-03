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

/** Visit at most eight recently active channels sequentially per READY. */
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
  const oldest = now - Math.min(deps.maxAgeMs ?? CATCH_UP_MAX_AGE_MS, CATCH_UP_MAX_AGE_MS);
  const ageFloor = snowflakeAtMs(oldest);
  // Start at whichever is newer: the cursor, or the age limit. A cursor
  // from last month would otherwise page through a month of history.
  let after =
    compareSnowflakes(cursorId, ageFloor) >= 0 ? cursorId : ageFloor;
  const pending: DiscordMessageEvent[] = [];
  let newest: string | null = null;
  try {
    for (let page = 0; page < Math.min(deps.maxPages ?? CATCH_UP_MAX_PAGES, CATCH_UP_MAX_PAGES); page++) {
      if (!allowed()) return 0;
      const pageRows = (await deps.api.listMessagesAfter(channelId, after, 100)).slice(0, 100);
      if (!allowed()) return 0;
      const ids = pageRows.filter(row => row && (row.channel_id === undefined || row.channel_id === channelId)
        && (row.guild_id === undefined || row.guild_id === guildId)).map(row => row.id).filter(isSnowflake).filter(id =>
        compareSnowflakes(id, after) > 0 && snowflakeTimeMs(id) <= now).sort(compareSnowflakes);
      const next = ids.at(-1);
      if (!next) break;
      const seen = new Set(pending.map(item => item.id));
      for (const raw of pageRows) {
        if (!raw || typeof raw !== "object") continue;
        const event = toEvent(raw, channelId, guildId);
        if (!event || compareSnowflakes(event.id, after) <= 0 || seen.has(event.id)
          || snowflakeTimeMs(event.id) < oldest || snowflakeTimeMs(event.id) > now) continue;
        if (entry.binding && (event.author?.id !== entry.binding.ownerId || event.author?.bot
          || event.mentions?.length || /^\s*[!/]/.test(event.content) || !event.content.trim())) continue;
        pending.push(event);
        seen.add(event.id);
      }
      pending.sort((a, b) => compareSnowflakes(a.id, b.id));
      const cap = Math.max(0, Math.min(deps.maxDelivered ?? CATCH_UP_MAX_DELIVERED, CATCH_UP_MAX_DELIVERED));
      if (pending.length > cap) pending.splice(0, pending.length - cap);
      newest = next;
      after = next;
      if (pageRows.length < 100) break;
    }
  } catch (err) {
    deps.logger.warn("discord: catch-up history read failed");
    // The channel is gone or the bot lost access: stop asking.
    if (
      err instanceof DiscordApiError &&
      (err.status === 403 || err.status === 404)
    ) {
      deps.cursor.forget(channelId);
      return 0;
    }
  }

  let delivered = 0;
  for (const event of pending) {
    // Advance first: a crash in the middle of a turn must not run that
    // turn a second time on the next start.
    if (!allowed() || !deps.cursor.advance(channelId, event.id, guildId)) return 0;
    try {
      await deps.deliver(event);
      delivered++;
    } catch { deps.logger.warn("discord: catch-up delivery failed"); }
  }
  // Past everything read, not just what was delivered, so the next
  // catch-up does not page through the same bot replies again.
  if (newest !== null && allowed()) deps.cursor.advance(channelId, newest, guildId);
  return delivered;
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

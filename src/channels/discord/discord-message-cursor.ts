/**
 * Last processed Discord message per channel (ATO-2248), stored next to
 * the session pointer at `<stateDir>/discord-session-cursor.json`.
 *
 * The cursor is what lets the channel catch up after a restart or a
 * gateway session that could not be resumed: on READY it reads each
 * known channel's history after its cursor. A channel gets a cursor the
 * first time a message from it passes the owner gate, so the bot never
 * backfills a channel nobody used it from.
 *
 * File shape (hand-editable, same robustness contract as the session
 * pointer: corrupt reads as empty, writes are tmp + rename):
 *
 *     {
 *       "version": 1,
 *       "channels": {
 *         "<channelId>": { "lastMessageId": "…", "guildId": "…", "updatedAt": 1 }
 *       }
 *     }
 *
 * `guildId` is kept because a REST message carries no `guild_id`: a
 * backfilled guild message must still meet the guild rules (mention
 * required), not the DM ones.
 */

import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  unlinkSync,
  openSync,
  readSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

export type DiscordReplayBinding = { ownerId: string; botId: string; sessionId: string; birthId: string };

export interface DiscordCursorEntry {
  binding?: DiscordReplayBinding;
  claims?: string[];
  droppedThrough?: string;
  lastMessageId: string;
  /** Absent for a DM channel. */
  guildId?: string;
  updatedAt?: number;
}

const FILE_VERSION = 1;
/** Oldest entries go first past this many channels. */
const MAX_CHANNELS = 32;
const MAX_CLAIMS = 64;
/** Discord epoch (2015-01-01T00:00:00Z) in ms. */
const DISCORD_EPOCH_MS = 1_420_070_400_000n;

/** `<stateDir>/discord-session.json` -> `<stateDir>/discord-session-cursor.json`. */
export function cursorPathFor(sessionPointerPath: string): string {
  return sessionPointerPath.endsWith(".json")
    ? `${sessionPointerPath.slice(0, -".json".length)}-cursor.json`
    : `${sessionPointerPath}-cursor.json`;
}

export function isSnowflake(id: unknown): id is string {
  return typeof id === "string" && /^\d{1,20}$/.test(id);
}

/** Negative when `a` is older than `b`. Both must be snowflakes. */
export function compareSnowflakes(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** When Discord created the object with this id (ms since epoch). */
export function snowflakeTimeMs(id: string): number {
  return Number((BigInt(id) >> 22n) + DISCORD_EPOCH_MS);
}

/** The smallest snowflake created at `ms`; a valid `after=` bound. */
export function snowflakeAtMs(ms: number): string {
  const sinceEpoch = BigInt(Math.max(0, Math.floor(ms))) - DISCORD_EPOCH_MS;
  return (sinceEpoch > 0n ? sinceEpoch << 22n : 0n).toString();
}

export class DiscordMessageCursor {
  private cache: Record<string, DiscordCursorEntry> | null = null;

  constructor(
    private readonly path: string,
    private readonly now: () => number = Date.now,
  ) {}

  get(channelId: string): DiscordCursorEntry | undefined {
    return this.load()[channelId];
  }

  has(channelId: string): boolean {
    return this.get(channelId) !== undefined;
  }

  entries(): Array<{ channelId: string; entry: DiscordCursorEntry }> {
    return Object.entries(this.load()).map(([channelId, entry]) => ({
      channelId,
      entry,
    }));
  }

  /**
   * Move the channel's cursor to `messageId` when it is newer than the
   * stored one (creating the entry if needed). Never moves backwards
   * and never throws: a non-snowflake id is ignored.
   */
  advance(channelId: string, messageId: string, guildId?: string, binding?: DiscordReplayBinding): boolean {
    if (!isSnowflake(messageId)) return false;
    const chats = this.load();
    const existing = chats[channelId];
    if (
      existing &&
      compareSnowflakes(messageId, existing.lastMessageId) <= 0
    ) {
      return true;
    }
    const kept = guildId ?? existing?.guildId;
    const next = { ...chats };
    next[channelId] = {
      ...existing,
      ...(kept === undefined ? {} : { guildId: kept }),
      lastMessageId: messageId,
      binding: binding ?? existing?.binding,
      updatedAt: this.now(),
    };
    return this.write(next);
  }

  /** A reservation is durable before dispatch; a failed write leaves eligibility unchanged. */
  claimDelivery(channelId: string, id: string, scope: DiscordReplayBinding): boolean {
    const rows = this.load();
    const entry = rows[channelId];
    const binding = entry?.binding;
    if (!isSnowflake(id) || !entry || !binding || binding.ownerId !== scope.ownerId || binding.botId !== scope.botId
      || binding.sessionId !== scope.sessionId || binding.birthId !== scope.birthId || entry.claims?.includes(id)
      || (entry.droppedThrough && compareSnowflakes(id, entry.droppedThrough) <= 0)) return false;
    const claims = [...(entry.claims ?? []), id].sort(compareSnowflakes);
    const droppedThrough = claims.length > MAX_CLAIMS ? claims.shift() : entry.droppedThrough;
    return this.write({ ...rows, [channelId]: { ...entry, claims, droppedThrough,
      lastMessageId: compareSnowflakes(id, entry.lastMessageId) > 0 ? id : entry.lastMessageId, updatedAt: this.now() } });
  }

  /** Forget a channel (deleted, or the bot lost access). */
  forget(channelId: string): void {
    const chats = this.load();
    if (!(channelId in chats)) return;
    const next = { ...chats };
    delete next[channelId];
    this.write(next);
  }

  private load(): Record<string, DiscordCursorEntry> {
    if (this.cache) return this.cache;
    this.cache = readCursorFile(this.path);
    return this.cache;
  }

  private write(chats: Record<string, DiscordCursorEntry>): boolean {
    const keys = Object.keys(chats);
    if (keys.length > MAX_CHANNELS) {
      keys
        .sort((a, b) => (chats[a]!.updatedAt ?? 0) - (chats[b]!.updatedAt ?? 0))
        .slice(0, keys.length - MAX_CHANNELS)
        .forEach((key) => delete chats[key]);
    }
    const tmp = `${this.path}.tmp-${randomUUID()}`;
    let created = false;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      const fd = openSync(tmp, "wx", 0o600);
      created = true;
      try {
        writeFileSync(fd, JSON.stringify({ version: FILE_VERSION, channels: chats }));
        fsyncSync(fd);
      } finally { closeSync(fd); }
      renameSync(tmp, this.path);
      created = false;
      this.cache = chats;
      return true;
    } catch { return false; }
    finally { if (created) { try { unlinkSync(tmp); } catch { /* The write already failed. */ } } }

  }
}

function readCursorFile(path: string): Record<string, DiscordCursorEntry> {
  let parsed: unknown;
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const buffer = Buffer.allocUnsafe(512 * 1024 + 1);
    let used = 0;
    while (used < buffer.length) {
      const n = readSync(fd, buffer, used, buffer.length - used, null);
      if (n === 0) break;
      used += n;
    }
    if (used === buffer.length) return {};
    parsed = JSON.parse(buffer.toString("utf8", 0, used));
  } catch {
    return {};
  } finally { if (fd !== undefined) closeSync(fd); }
  const payload = parsed as { version?: unknown; channels?: unknown } | null;
  if (payload?.version !== FILE_VERSION) return {};
  const channels = payload.channels;
  if (!channels || typeof channels !== "object" || Array.isArray(channels)) {
    return {};
  }
  const out: Record<string, DiscordCursorEntry> = Object.create(null);
  for (const [channelId, raw] of Object.entries(channels).slice(0, MAX_CHANNELS)) {
    const entry = raw as Record<string, unknown> | null;
    if (!entry || !isSnowflake(entry.lastMessageId)) continue;
    const binding = entry.binding as DiscordReplayBinding | undefined;
    out[channelId] = {
      ...(Array.isArray(entry.claims) && { claims: entry.claims.filter(isSnowflake).slice(-MAX_CLAIMS) }),
      ...(isSnowflake(entry.droppedThrough) && { droppedThrough: entry.droppedThrough }),
      ...(binding && isSnowflake(binding.ownerId) && isSnowflake(binding.botId) &&
        typeof binding.sessionId === "string" && binding.sessionId.length <= 160 && typeof binding.birthId === "string" && binding.birthId.length <= 160
        ? { binding: { ownerId: binding.ownerId, botId: binding.botId, sessionId: binding.sessionId, birthId: binding.birthId } } : {}),
      lastMessageId: entry.lastMessageId,
      ...(typeof entry.guildId === "string" ? { guildId: entry.guildId } : {}),
      ...(typeof entry.updatedAt === "number"
        ? { updatedAt: entry.updatedAt }
        : {}),
    };
  }
  return out;
}

/**
 * Ids this process already handed to the inbound path, so a message
 * that arrives both live and in a backfill (or twice through a gateway
 * replay) runs once. Bounded; the oldest id goes first.
 */
export class RecentMessageIds {
  private readonly ids = new Set<string>();

  constructor(private readonly limit = 1000) {}

  /** True the first time `id` is seen, false for a repeat. */
  claim(id: string): boolean {
    if (this.ids.has(id)) return false;
    this.ids.add(id);
    if (this.ids.size > this.limit) {
      const oldest = this.ids.values().next().value;
      if (oldest !== undefined) this.ids.delete(oldest);
    }
    return true;
  }
}

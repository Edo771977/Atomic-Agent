/** A verified installation and the inbound DM address, independent of reply layout. */
export interface SlackDmOrigin {
  team: string;
  bot: string;
  owner: string;
  channel: string;
  threadTs?: string;
}

const PREFIX = "slack-dm-v1:";
export function slackDmPointerKey(origin: SlackDmOrigin): string {
  return PREFIX + JSON.stringify([origin.team, origin.bot, origin.owner, origin.channel, origin.threadTs ?? null]);
}

export function readSlackDmOrigin(key: string): SlackDmOrigin | null {
  if (!key.startsWith(PREFIX) || key.length > 1024) return null;
  try {
    const parts: unknown = JSON.parse(key.slice(PREFIX.length));
    if (!Array.isArray(parts) || parts.length !== 5) return null;
    const [team, bot, owner, channel, threadTs] = parts;
    if (![team, bot, owner, channel].every(id => typeof id === "string" && /^[A-Za-z0-9]{1,128}$/.test(id))
      || (threadTs !== null && (typeof threadTs !== "string" || !/^\d{1,20}(?:\.\d{1,10})?$/.test(threadTs)))) return null;
    const origin: SlackDmOrigin = { team, bot, owner, channel, ...(threadTs === null ? {} : { threadTs }) };
    return slackDmPointerKey(origin) === key ? origin : null;
  } catch { return null; }
}

export type SlackInstallation =
  | { team: string; bot: string }
  | { team: null; bot: string; connectionId: string };

export function slackDmRouteKey(installation: SlackInstallation | undefined, owner: string, channel: string, threadTs?: string): string {
  if (!installation) return `dm:${channel}`;
  if (installation.team === null) {
    return "slack-dm-connection:" + JSON.stringify([installation.connectionId, owner, channel, threadTs ?? null]);
  }
  return slackDmPointerKey({ team: installation.team, bot: installation.bot, owner, channel, ...(threadTs && { threadTs }) });
}

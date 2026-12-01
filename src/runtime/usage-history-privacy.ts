import type { SessionUsageLedger } from "../session/usage-meter.js";

/** Only explicit ownership and a known ordinary chat can authorize durable history. */
export function createUsageHistoryPrivacy(deps: {
  ledger: Pick<SessionUsageLedger, "ownerSessionId">;
  privacy: (id: string) => boolean | null;
  activePrivate: (id: string) => boolean;
}): (id: string | undefined) => boolean {
  return id => {
    if (id === undefined) return false;
    try {
      const owner = deps.ledger.ownerSessionId(id);
      return !deps.activePrivate(owner) && deps.privacy(owner) === false;
    } catch { return false; }
  };
}

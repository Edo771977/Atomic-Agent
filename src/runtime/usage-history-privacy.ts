import type { SessionUsageLedger } from "../session/usage-meter.js";

/** Host-created permit: metadata consumers reuse this single resolved owner. */
export interface UsageHistoryPermit { (): boolean; readonly ownerSessionId: string }

/** A permit is tied to one explicit owner's birth at admission and rechecked at completion. */
export function createUsageHistoryPrivacy(deps: {
  ledger: Pick<SessionUsageLedger, "ownerSessionId">;
  snapshot: (id: string) => { birthId: string; incognito: boolean } | null;
  activePrivate: (id: string) => boolean;
}): (id: string | undefined) => UsageHistoryPermit | undefined {
  return id => {
    if (id === undefined) return undefined;
    try {
      const owner = deps.ledger.ownerSessionId(id);
      const admitted = deps.snapshot(owner);
      if (!admitted || admitted.incognito || deps.activePrivate(owner) || !admitted.birthId || admitted.birthId.length > 256) return undefined;
      const birthId = admitted.birthId;
      const permitted = () => {
        try {
          const current = deps.snapshot(owner);
          return !deps.activePrivate(owner) && current?.birthId === birthId && current.incognito === false;
        } catch { return false; }
      };
      return Object.assign(permitted, { ownerSessionId: owner });
    } catch { return undefined; }
  };
}

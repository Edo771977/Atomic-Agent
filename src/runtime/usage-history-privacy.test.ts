import { expect, it } from "vitest";
import { SessionUsageLedger } from "../session/usage-meter.js";
import { createUsageHistoryPrivacy } from "./usage-history-privacy.js";

it("uses explicit bounded worker ownership and fails closed for private, missing or broken state", () => {
  const ledger = new SessionUsageLedger();
  ledger.forward("public-worker", "public");
  ledger.forward("private-worker", "private");
  ledger.forward("first-turn-worker", "first-turn");
  const privacy = new Map<string, { birthId: string; incognito: boolean }>([
    ["public", { birthId: "birth-1", incognito: false }], ["private", { birthId: "birth-2", incognito: true }],
    ["first-turn", { birthId: "birth-3", incognito: false }],
  ]);
  const capture = createUsageHistoryPrivacy({ ledger, snapshot: id => privacy.get(id) ?? null, activePrivate: id => id === "first-turn" });
  const permit = capture("public-worker");
  expect(permit?.()).toBe(true);
  for (const id of ["private-worker", "first-turn-worker", "missing", "fusion/public:forged", undefined]) expect(capture(id)).toBeUndefined();
  privacy.set("public", { birthId: "birth-1", incognito: true }); expect(permit?.()).toBe(false);
  privacy.set("public", { birthId: "birth-4", incognito: false }); expect(permit?.()).toBe(false);
  expect(createUsageHistoryPrivacy({ ledger, snapshot: () => { throw new Error("unreadable"); }, activePrivate: () => false })("public")).toBeUndefined();
});

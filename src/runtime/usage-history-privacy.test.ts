import { expect, it } from "vitest";
import { SessionUsageLedger } from "../session/usage-meter.js";
import { createUsageHistoryPrivacy } from "./usage-history-privacy.js";

it("uses explicit bounded worker ownership and fails closed for private, missing or broken state", () => {
  const ledger = new SessionUsageLedger();
  ledger.forward("public-worker", "public");
  ledger.forward("private-worker", "private");
  ledger.forward("first-turn-worker", "first-turn");
  const privacy = new Map<string, boolean>([["public", false], ["private", true], ["first-turn", false]]);
  const allowed = createUsageHistoryPrivacy({ ledger, privacy: id => privacy.get(id) ?? null, activePrivate: id => id === "first-turn" });
  expect(allowed("public-worker")).toBe(true);
  for (const id of ["private-worker", "first-turn-worker", "missing", "fusion/public:forged", undefined]) expect(allowed(id)).toBe(false);
  expect(createUsageHistoryPrivacy({ ledger, privacy: () => { throw new Error("unreadable"); }, activePrivate: () => false })("public")).toBe(false);
});

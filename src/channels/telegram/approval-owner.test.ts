import { describe, expect, it } from "vitest";
import { bindTelegramApprovalRoute, sameTelegramApprovalOwner } from "./approval-grant-context.js";

describe("Telegram approval owner binding", () => {
  const owner = { userId: 17 };
  it("recognizes the same verified owner binding across reconnects", () => {
    expect(sameTelegramApprovalOwner(owner, owner)).toBe(true);
  });
  it.each([{ userId: 23 }, { userId: 17 }, { userId: null }])("requires the original binding", live => {
    expect(sameTelegramApprovalOwner(owner, live)).toBe(false);
  });
  it.each([null, 0, -4, Number.NaN])("rejects uncertain ownership before an offer", userId => {
    const unverified = { userId };
    expect(sameTelegramApprovalOwner(unverified, unverified)).toBe(false);
  });
});

it("requires both live owner and bridge identity for a bound route", () => {
  const owner = { userId: 17 };
  const bridge = {};
  let liveOwner = owner;
  let liveBridge: object | null = bridge;
  const current = bindTelegramApprovalRoute(owner, () => liveOwner, () => liveBridge === bridge);
  expect(current()).toBe(true);
  liveBridge = null;
  expect(current()).toBe(false);
  liveBridge = bridge;
  liveOwner = { userId: 17 };
  expect(current()).toBe(false);
});

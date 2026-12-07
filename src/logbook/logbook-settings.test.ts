import { describe, expect, it } from "vitest";
import { DEFAULT_LOGBOOK_SETTINGS, logbookCapturing, parseLogbookSettings } from "./logbook-settings.js";

describe("pure logbook settings prerequisite", () => {
  it("is off for absent, malformed and nonboolean opt-in", () => {
    for (const raw of [null, [], "true", { enabled: "true" }]) expect(parseLogbookSettings(raw).enabled).toBe(false);
    expect(DEFAULT_LOGBOOK_SETTINGS.enabled).toBe(false);
  });
  it("normalizes bounded intervals, retention and trimmed app names without IO", () => {
    expect(parseLogbookSettings({ intervalMinutes: 0, retentionDays: 999, excludeApps: [" Mail "] })).toMatchObject({
      intervalMinutes: 1, retentionDays: 365, excludeApps: ["Mail"],
    });
    expect(parseLogbookSettings({ intervalMinutes: NaN }).intervalMinutes).toBe(5);
  });
  it.each([Array.from({ length: 51 }, (_, n) => `app-${n}`), ["x".repeat(201)], ["Mail", 42], "Mail"])("fails closed on a malformed exclusion list instead of enabling capture after dropping an app", excludeApps => {
    expect(parseLogbookSettings({ enabled: true, excludeApps }).enabled).toBe(false);
  });
  it("does not share mutable app arrays across parse calls", () => {
    const first = parseLogbookSettings(null); first.excludeApps.push("Mail");
    expect(parseLogbookSettings(null).excludeApps).toEqual([]);
  });
  it("treats a pause as a relative decision at the supplied clock", () => {
    const start = 100;
    const on = { ...parseLogbookSettings(null), enabled: true, pausedUntil: start + 10 };
    expect(logbookCapturing(on, start)).toBe(false);
    expect(logbookCapturing(on, start + 10)).toBe(true);
    expect(logbookCapturing({ ...on, enabled: false }, start + 10)).toBe(false);
  });
});

it("preserves title-only exclusions and a separate valid standup clock", () => {
  expect(parseLogbookSettings({titleOnlyApps:[" Mail "],standupAt:"09:30"})).toMatchObject({titleOnlyApps:["Mail"],standupAt:"09:30"});
  expect(parseLogbookSettings({standupAt:"24:00"})).toMatchObject({standupAt:null});
});
it("fails closed rather than capture after dropping an invalid title-only app", () => {
  expect(parseLogbookSettings({enabled:true,titleOnlyApps:["x".repeat(201)]}).enabled).toBe(false);
});

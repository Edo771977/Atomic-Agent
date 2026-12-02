import { expect, it } from "vitest";
import { FanoutPathTracker, fanoutPathReport, workMs } from "./critical-path.js";

it("deducts the observed provider wait and held checks once, leaving the pre-dispatch wait outside row duration", () => {
  const served = { id: "a", durationMs: 120, queueWaitMs: 30, queuedMs: 30, heldMs: 40, schedulerQueueWaitMs: 75 };
  expect(workMs(served)).toBe(50);
});
it("counts no work for a worker which never reached a first token", () => {
  const row = { id: "a", durationMs: 120, queueWaitMs: null, queuedMs: 120 };
  expect(workMs(row)).toBe(0);
});
it.each([0, Infinity, NaN])("omits unproved local capacity %s", localSlots => {
  const report = fanoutPathReport({tasks: [{ id: "a", durationMs: 10 }], dependencies: new Map(), wallMs: 20, localSlots, isLocal: () => true });
  expect(report.idleLocalSlotMs).toBeNull();
});
it("omits inconsistent local occupancy when work exceeds the measured capacity window", () => {
  expect(fanoutPathReport({tasks: [{ id: "a", durationMs: 100 }], dependencies: new Map(), wallMs: 20, localSlots: 1, isLocal: () => true }).idleLocalSlotMs).toBeNull();
});

it("links repeated attempts and split leaves before a dependent, omitting carried and unstarted tasks", () => {
  const tracker = new FanoutPathTracker(new Map([["final", ["parent", "carried"]]]));
  const local = (id: string) => id === "parent";
  tracker.record([{ id: "parent", durationMs: 20 }], 0, 20, local);
  tracker.record([{ id: "parent", durationMs: 10 }], 25, 35, local);
  const join = tracker.split("parent", ["short", "long"], new Map());
  tracker.record([{ id: "short", durationMs: 5 }, { id: "long", durationMs: 10 }], 40, 50, local);
  join();
  tracker.record([{ id: "final", durationMs: 8 }, { id: "unstarted", durationMs: 0, error: "not started: aborted" }], 51, 59, local);
  expect(tracker.report(1)).toEqual({
    critical: { path: ["parent", "parent", "long", "final"], ms: 48 }, totalWorkMs: 53, idleLocalSlotMs: 29,
  });
});

it("omits idle for cloud workers and for attempts spanning a replacement provider", () => {
  const tracker = new FanoutPathTracker(new Map());
  tracker.record([{ id: "worker", durationMs: 10 }], 0, 10, () => false);
  expect(tracker.report(2).idleLocalSlotMs).toBeNull();
  tracker.record([{ id: "retry", durationMs: 10, escalationRerun: {
    providerId: "replacement", model: null, requestedModel: null,
  } }], 11, 21, () => true);
  expect(tracker.report(2)).toMatchObject({ totalWorkMs: 20, idleLocalSlotMs: null });
});

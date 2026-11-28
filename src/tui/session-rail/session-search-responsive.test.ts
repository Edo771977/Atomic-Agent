import { expect, it, vi } from "vitest";
import type { SessionPickerEntry } from "../tui-state.js";
import { createIndexedSessionPickerSearch } from "./session-search.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

it("prepares lowercase transcript text in build ticks, never while typing", () => {
  const queued: Array<() => void> = [];
  const controller = createSessionPickerSearchIndex({ index: { sync: () => 0, match: () => [] },
    source: () => [{ text: "ordinary ".repeat(20_000) + "sentinel" }], schedule: task => queued.push(task) });
  const entries: SessionPickerEntry[] = Array.from({ length: 5000 }, (_, n) => ({ sessionId: `s${n}`, preview: "title", updatedAt: 1, workingDir: "/fixture", turnCount: 1, stepCount: 0, pinned: false }));
  controller.search(entries, "sentinel");
  while (queued.length) queued.shift()!();
  const lower = vi.spyOn(String.prototype, "toLowerCase");
  try {
    controller.search(entries, "sentinel");
    controller.search(entries, "ordinary");
    expect(lower.mock.contexts.filter(value => String(value).length > 10_000)).toHaveLength(0);
  } finally { lower.mockRestore(); }
});

it("keeps FTS hits for loaded sessions beyond the prepared-text cap", () => {
  const queued: Array<() => void> = [];
  const controller = createSessionPickerSearchIndex({ index: { sync: () => 0,
    match: () => [{ sessionId: "s4999", workingDir: "/fixture", updatedAt: 1, snippet: "w142TailSentinel" }] },
    source: () => [], schedule: task => queued.push(task) });
  const entries: SessionPickerEntry[] = Array.from({ length: 5000 }, (_, n) => ({ sessionId: `s${n}`, preview: "title", updatedAt: 1, workingDir: "/fixture", turnCount: 7, stepCount: 3, pinned: n === 4999 }));
  controller.search(entries, "w142TailSentinel");
  while (queued.length) queued.shift()!();
  expect(controller.search(entries, "w142TailSentinel")).toEqual([{ ...entries[4999], preview: "w142TailSentinel" }]);
});

it("keeps transcript reads off the keystroke for 5000 loaded sessions", async () => {
  const source = vi.fn(() => [{ text: "w142 transcript sentinel" }]);
  const match = vi.fn(() => []);
  // Before #1848 the application wires the synchronous matcher. Keep the same
  // behavioural probe runnable on that base and on the new controller.
  const modulePath = "./session-search-index.js";
  const mod = await import(modulePath).catch(() => null);
  const queued: Array<() => void> = [];
  const controller = mod?.createSessionPickerSearchIndex({ index: { sync: () => 0, match }, source, schedule: (task: () => void) => queued.push(task) });
  const search = controller?.search ?? createIndexedSessionPickerSearch(match, source);
  const entries: SessionPickerEntry[] = Array.from({ length: 5000 }, (_, n) => ({ sessionId: `s${n}`, preview: "ordinary title", updatedAt: 1, workingDir: "/fixture", turnCount: 1, stepCount: 0, pinned: false }));
  search(entries, "w142");
  expect(source).not.toHaveBeenCalled();
  expect(match).not.toHaveBeenCalled();
  let ticks = 0;
  while (queued.length) {
    const before = source.mock.calls.length;
    queued.shift()!();
    expect(source.mock.calls.length - before).toBeLessThanOrEqual(8);
    ticks++;
  }
  expect(ticks).toBeGreaterThan(1);
  source.mockClear();
  search(entries, "transcript");
  search(entries, "sentinel");
  expect(source).not.toHaveBeenCalled();
});

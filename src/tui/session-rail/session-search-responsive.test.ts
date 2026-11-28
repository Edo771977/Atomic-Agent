import { expect, it, vi } from "vitest";
import type { SessionPickerEntry } from "../tui-state.js";
import { createIndexedSessionPickerSearch } from "./session-search.js";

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

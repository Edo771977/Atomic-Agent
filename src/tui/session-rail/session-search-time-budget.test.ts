import { expect, it } from "vitest";
import { createSessionPickerSearchIndex } from "./session-search-index.js";
import type { SessionPickerEntry } from "../tui-state.js";

it("bounds every build tick to 16 ms plus one session using a fake clock", () => {
  let time = 0, remaining = 75;
  const queue: Array<() => void> = [];
  const options = {
    index: {
      sync: (budget: number) => { const processed = Math.min(remaining, budget); time += processed * 10; remaining -= processed; return remaining; },
      match: () => [],
      isSearchable: () => { time += 3; return true; },
    },
    source: () => { time += 10; return [{ text: "sentinel" }]; },
    schedule: (task: () => void) => queue.push(task),
    now: () => time,
  };
  const index = createSessionPickerSearchIndex(options);
  const entries: SessionPickerEntry[] = Array.from({ length: 80 }, (_, n) => ({ sessionId: `s${n}`, workingDir: "/fixture", updatedAt: 1, preview: "title", turnCount: 1, stepCount: 0, pinned: false }));
  index.search(entries, "sentinel");
  while (queue.length) {
    const start = time;
    queue.shift()!();
    // Eligibility + a transcript read form one session's work (13 ms).
    expect(time - start).toBeLessThanOrEqual(16 + 13);
  }
  expect(index.building(entries, "sentinel")).toBe(false);
  expect(remaining).toBe(0);
});

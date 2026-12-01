import { expect, it } from "vitest";
import { parseMacProcessTable, readProcessTable } from "./tool-process-identity.js";

it("excludes exactly the macOS observer PID and dead members, retaining other group members", () => {
  const rows = [
    "41 1 41 deadbeef Ss Mon Nov 30 10:00:00 2026",
    "42 41 41 deadbeef R Mon Nov 30 10:00:01 2026",
    "43 1 41 deadbeef S Mon Nov 30 10:00:02 2026",
    "44 1 41 deadbeef Z Mon Nov 30 10:00:03 2026",
  ].join("\n");
  const table = parseMacProcessTable(rows, 42);
  expect([...table.keys()]).toEqual([41, 43]);
  expect(table.get(43)?.group).toBe("41");
});
it.skipIf(process.platform !== "linux")("refuses an overflowing Linux process snapshot instead of silently truncating it", () => {
  expect(() => readProcessTable({ linuxEntries: Array.from({ length: 65537 }, (_, i) => String(i + 1)) })).toThrow(/indeterminate/i);
});

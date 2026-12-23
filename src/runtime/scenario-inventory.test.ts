import { once } from "node:events";
import { spawn } from "node:child_process";
import { expect, it } from "vitest";
import { birthMs, cimRows, compareInventories, nativeRows, residualRows } from "./scenario-inventory.fixture.js";

const birth = "133444736001239990";
const row = { pid: 7, parent: 2, birth };
const cim = { ...row, birth: "/Date(1700000000123)/" };

it("truncates FILETIME with integer precision and keeps missing observations missing", () => {
  expect(birthMs(birth)).toBe(1700000000123);
  expect(birthMs("116444736000010000")).toBe(1);
  expect(birthMs("133444736001239999")).toBe(1700000000123);
  expect(birthMs(cim.birth)).toBe(1700000000123);
  for (const bad of ["", "0", "x", "116444736000000000", "/Date()/", "18446744073709551616"])
    expect(birthMs(bad)).toBeUndefined();
});

it("fails an unavailable or empty inventory and propagates probe failures", () => {
  expect(() => nativeRows(() => undefined)).toThrow();
  expect(() => nativeRows(() => new Map())).toThrow();
  expect(() => nativeRows(() => { throw Error("probe"); })).toThrow("probe");
});

it("compares parent and birth, allowing only observed turnover", () => {
  const extra = { ...row, pid: 8 };
  expect(compareInventories([row, extra], [cim], [row])).toEqual({ common: 1, exited: 1, born: 0 });
  expect(compareInventories([row], [cim, { ...cim, pid: 8 }], [row, extra])).toEqual({ common: 1, exited: 0, born: 1 });
  for (const changed of [{ parent: 3 }, { birth: "/Date(1700000000124)/" }, { birth: "" }])
    expect(() => compareInventories([row], [{ ...cim, ...changed }], [row])).toThrow();
  const reused = { ...row, birth: "133444736001249990" };
  expect(compareInventories([row], [{ ...cim, birth: "/Date(1700000000124)/" }], [reused], 1700000000124))
    .toEqual({ common: 0, exited: 1, born: 1 });
  expect(() => compareInventories([row, extra], [cim], [row, extra])).toThrow();
});

it("reports an owned survivor and distinguishes a reused PID", () => {
  expect(residualRows([row], [row])).toEqual([row]);
  expect(residualRows([row], [{ ...row, birth: "133444736001239980" }])).toEqual([]);
});

const live = process.platform === "win32" && process.env.ATOMIC_AGENT_SCENARIO_REPLAY_E2E === "1";
it.runIf(live)("cross-checks the native census independently of live rounds", () => {
  const start = Date.now();
  const result = compareInventories(nativeRows(), cimRows(), nativeRows(), start);
  console.info("CHECK_CENSUS " + JSON.stringify(result));
  expect(result.common).toBeGreaterThan(0);
}, 120000);

it.runIf(live)("detects a deliberately surviving child and clears only after exit", async () => {
  const child = spawn(process.execPath, ["-e", "process.stdin.resume()"], { windowsHide: true });
  const closed = once(child, "close");
  try {
    await once(child, "spawn");
    const owned = nativeRows().filter(row => row.pid === child.pid && row.parent === process.pid);
    expect(owned).toHaveLength(1);
    expect(residualRows(owned, nativeRows())).toEqual(owned);
    child.stdin.end();
    await closed;
    expect(residualRows(owned, nativeRows())).toEqual([]);
  } finally { child.stdin.end(); await closed; }
}, 30000);

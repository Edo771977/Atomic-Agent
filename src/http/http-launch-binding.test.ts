import { afterEach, expect, it, vi } from "vitest";
import { createHttpLaunchMonitor } from "./http-launch-binding.js";

afterEach(() => vi.useRealTimers());
const binding = { pid: 42, pidStartTimeMs: 1000, serverPid: process.pid, pidStartId: "boot:123" };

it("reads identity once on registration and only checks liveness on requests and heartbeats", async () => {
  let now = 0;
  let alive = true;
  const read = vi.fn(async () => ({ pidStartTimeMs: 1000, pidStartId: "boot:123" }));
  const monitor = createHttpLaunchMonitor({ now: () => now, isAlive: () => alive, readIdentity: read });
  expect(await monitor.authorize(binding)).toBe(true);
  for (let n = 0; n < 100; n++) expect(monitor.isLive(binding)).toBe(true);
  now = 29_999;
  expect(await monitor.authorize(binding)).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
  alive = false;
  expect(monitor.isLive(binding)).toBe(false);
  alive = true;
  expect(monitor.isLive(binding)).toBe(false); // a dead PID never resurrects
});

it("a slow or failing refresh neither blocks requests nor interrupts a live stream", async () => {
  let now = 0;
  let finish!: (value: { pidStartTimeMs: number; pidStartId: string }) => void;
  const read = vi.fn().mockResolvedValueOnce({ pidStartTimeMs: 1000, pidStartId: "boot:123" })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("PowerShell timed out"));
  const monitor = createHttpLaunchMonitor({ now: () => now, isAlive: () => true, readIdentity: read });
  expect(await monitor.authorize(binding)).toBe(true);
  now = 30_000;
  expect(monitor.isLive(binding)).toBe(true);
  expect(await monitor.authorize(binding)).toBe(true);
  now = 100_000;
  expect(monitor.isLive(binding)).toBe(true);
  expect(read).toHaveBeenCalledTimes(2); // no overlapping probes
  finish({ pidStartTimeMs: 1000, pidStartId: "boot:123" });
  await new Promise(resolve => setImmediate(resolve));
  expect(monitor.isLive(binding)).toBe(true);
  expect(read).toHaveBeenCalledTimes(2); // 30 seconds since completion
  now += 30_000;
  expect(monitor.isLive(binding)).toBe(true);
  await new Promise(resolve => setImmediate(resolve));
  expect(monitor.isLive(binding)).toBe(true);
});

it("ignores wall clock jumps but revokes on a confirmed change of start identity", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  let now = 0;
  const read = vi.fn().mockResolvedValueOnce({ pidStartTimeMs: 1000, pidStartId: "boot:123" })
    .mockResolvedValueOnce({ pidStartTimeMs: 9_000_000, pidStartId: "boot:123" })
    .mockResolvedValue({ pidStartTimeMs: 9_000_000, pidStartId: "boot:456" });
  const monitor = createHttpLaunchMonitor({ now: () => now, isAlive: () => true, readIdentity: read });
  expect(await monitor.authorize(binding)).toBe(true);
  vi.setSystemTime(new Date("2040-01-01")); now = 30_000;
  expect(monitor.isLive(binding)).toBe(true);
  await new Promise(resolve => setImmediate(resolve));
  expect(monitor.isLive(binding)).toBe(true);
  vi.setSystemTime(new Date("2000-01-01")); now = 60_000;
  expect(monitor.isLive(binding)).toBe(true);
  await new Promise(resolve => setImmediate(resolve));
  expect(monitor.isLive(binding)).toBe(false);
});

it("fails closed on unknown initial identity and shares concurrent registration", async () => {
  const read = vi.fn(async () => ({}));
  const monitor = createHttpLaunchMonitor({ isAlive: () => true, readIdentity: read });
  expect(await Promise.all([monitor.authorize(binding), monitor.authorize(binding)])).toEqual([false, false]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(await monitor.authorize({ ...binding, serverPid: process.pid + 1 })).toBe(false);
});

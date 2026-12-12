import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocked = vi.hoisted(() => ({ spawn: vi.fn(), execFile: vi.fn() }));
vi.mock("node:child_process", () => mocked);
import { runDiagnostic } from "./windows-uia-diagnostics.mjs";
let child: EventEmitter & { pid?: number; exitCode: number | null; stdin: PassThrough; stdout: PassThrough; stderr: PassThrough };
beforeEach(() => {
  vi.useFakeTimers();
  child = Object.assign(new EventEmitter(), { exitCode: null, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  mocked.spawn.mockReturnValue(child); mocked.execFile.mockReset();
});
afterEach(() => { vi.useRealTimers(); });
const phase = (name: string, elapsedMs: number) => child.stderr.write(JSON.stringify({ phase: name, elapsedMs, reason: "none" }) + "\n");
it("keeps a six-second startup separate from five seconds of UIA work and accepts ordinary output", async () => {
  const pending = runDiagnostic({}, { source: "inert simulated helper" });
  await vi.advanceTimersByTimeAsync(6000); phase("ready", 6000);
  phase("tree", 6100); child.stdout.write("ordinary"); phase("exit", 6200);
  child.emit("close", 0); expect((await pending).report.reason).toBe("none");
});
it("refuses UIA work exceeding five seconds after readiness", async () => {
  const pending = runDiagnostic({}, { source: "inert simulated helper" });
  phase("ready", 100); await vi.advanceTimersByTimeAsync(5001);
  phase("exit", 5101); child.emit("close", 0);
  expect((await pending).report.reason).toBe("timeout");
});
it("bounds helper startup independently at fifteen seconds", async () => {
  const pending = runDiagnostic({}, { source: "inert simulated helper" });
  await vi.advanceTimersByTimeAsync(15001); child.emit("close", 1);
  expect((await pending).report.reason).toBe("startup-timeout");
});
it("does not charge delayed process close to completed UIA work", async () => {
  const pending = runDiagnostic({}, { source: "inert simulated helper" });
  phase("ready", 100); phase("tree", 110); phase("exit", 500);
  await vi.advanceTimersByTimeAsync(4000); child.emit("close", 0);
  expect((await pending).report.reason).toBe("none");
});
it("retains cancellation even after a successful UIA exit marker", async () => {
  const controller = new AbortController(); const pending = runDiagnostic({}, { source: "inert simulated helper", signal: controller.signal });
  phase("ready", 100); phase("exit", 500); controller.abort(); child.emit("close", 0);
  expect((await pending).report.reason).toBe("cancelled");
});
it("rejects a forged or reversed helper clock and permits a fresh ordinary helper", async () => {
  const pending = runDiagnostic({}, { source: "inert simulated helper" });
  phase("ready", 500); phase("exit", 100); child.emit("close", 0);
  expect((await pending).report.reason).not.toBe("none");
});

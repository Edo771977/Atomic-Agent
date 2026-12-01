import { afterEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawn } from "node:child_process";
import { runDiarize } from "./diarize-run.js";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

const input = { wav: "private-fixture.wav", segmentation: "seg.onnx", embedding: "emb.onnx" };
function processFixture() {
  const proc = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(() => true) });
  vi.mocked(spawn).mockReturnValue(proc as unknown as ReturnType<typeof spawn>);
  return proc;
}
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });

describe("diarizer process bounds", () => {
  it("never starts after pre-cancellation", async () => {
    const proc = processFixture();
    const run = runDiarize("fixture", input, { signal: AbortSignal.abort(), env: {} });
    proc.emit("exit", 1); proc.emit("close", 1);
    expect((await run).ok).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("does not copy child output, paths or private content into errors", async () => {
    const proc = processFixture();
    const run = runDiarize("fixture", input, { env: {} });
    proc.stderr.write("private-fixture.wav synthetic-private-diagnostic\n");
    proc.emit("exit", 7); proc.emit("close", 7);
    const result = await run;
    expect(result.ok).toBe(false);
    expect(result.error).not.toMatch(/private-fixture|synthetic-private-diagnostic/);
  });

  it("limits elapsed time and terminates an unresponsive child", async () => {
    vi.useFakeTimers();
    const proc = processFixture();
    const run = runDiarize("fixture", input, { timeoutMs: 100, env: {} } as Parameters<typeof runDiarize>[2]);
    await vi.advanceTimersByTimeAsync(101);
    const signalled = proc.kill.mock.calls.length;
    proc.emit("exit", 1); proc.emit("close", 1);
    expect(signalled).toBe(1);
    expect((await run).ok).toBe(false);
  });

  it("bounds stdout and pending stderr even without line breaks", async () => {
    for (const stream of ["stdout", "stderr"] as const) {
      const proc = processFixture();
      const run = runDiarize("fixture", input, { env: {} });
      proc[stream].write(Buffer.alloc(2 * 1024 * 1024, 97));
      proc.emit("exit", 0); proc.emit("close", 0);
      expect((await run).ok).toBe(false);
      expect(proc.kill).toHaveBeenCalledOnce();
    }
  });
});

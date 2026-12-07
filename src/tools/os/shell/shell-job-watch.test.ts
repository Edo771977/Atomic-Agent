import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommandJob, CommandJobExit } from "../../../sandbox/command-job.js";
import { compileWatchPattern, JobLineWatch, WATCH_MAX_LINES, WATCH_MAX_LINE_CHARS } from "./shell-job-watch.js";

function fake(initial = "") {
  let out = initial;
  let exited: CommandJobExit | null = null;
  let resolve!: (value: CommandJobExit) => void;
  const listeners = new Set<(text: string, stream: "stdout" | "stderr") => void>();
  const job = {
    command: "fixture", args: [], pid: 1, startedAt: 0,
    exit: new Promise<CommandJobExit>(r => { resolve = r; }),
    exited: () => exited, output: () => ({ stdout: out, stderr: "", truncated: false }),
    waitFor: async () => "elapsed" as const, stop() {}, kill() {},
    onOutput(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  } satisfies CommandJob;
  return {
    job,
    emit(text: string, stream: "stdout" | "stderr" = "stdout") { out += text; for (const fn of listeners) fn(text, stream); },
    finish() { exited = { exitCode: 0, signal: null, durationMs: 1 }; resolve(exited); },
    listenerCount: () => listeners.size,
  };
}
function pattern(raw: string): RegExp {
  const compiled = compileWatchPattern(raw); if (!compiled.ok) throw new Error(compiled.message); return compiled.pattern;
}
afterEach(() => { vi.useRealTimers(); });
describe("bounded watch patterns", () => {
  it("supports case-insensitive fixed-width atoms, classes, anchors and alternatives", () => {
    expect(pattern("^ready [0-9]$|error").test("READY 3")).toBe(true);
    expect(pattern("ready\\.").test("ready.")).toBe(true);
  });
  it.each(["", 5, "(unclosed", "a".repeat(129), "(a+)+$", "a*", "a{2}", "a\\1", "x|".repeat(17)])("refuses invalid or unbounded patterns: %s", raw => {
    expect(compileWatchPattern(raw).ok).toBe(false);
  });
});
describe("JobLineWatch portable event sequences", () => {
  it("matches newly printed output and keeps the job running", async () => {
    const f = fake("booting\n"); const watch = new JobLineWatch(f.job);
    const pending = watch.waitForLine(pattern("ready"), 0);
    f.emit("Server READY\n");
    const result = await pending;
    expect(result).toMatchObject({ kind: "matched", line: { text: "Server READY", stream: "stdout" }, before: [{ text: "booting" }] });
    expect(f.job.exited()).toBeNull();
  });
  it("seeds old output and consumes each match once", async () => {
    vi.useFakeTimers(); const f = fake("error 1\nerror 2\n"); const watch = new JobLineWatch(f.job);
    expect(await watch.waitForLine(pattern("error"), 0)).toMatchObject({ line: { text: "error 1" } });
    expect(await watch.waitForLine(pattern("error"), 0)).toMatchObject({ line: { text: "error 2" } });
    const third = watch.waitForLine(pattern("error"), 20); await vi.advanceTimersByTimeAsync(20);
    expect(await third).toMatchObject({ kind: "elapsed" });
  });
  it("reads stderr and flushes unterminated output once on exit", async () => {
    const f = fake(); const watch = new JobLineWatch(f.job);
    f.emit("warn\n", "stderr"); f.emit("FAILED without newline");
    expect(await watch.waitForLine(pattern("^warn$"), 0)).toMatchObject({ line: { stream: "stderr" } });
    f.finish();
    expect(await watch.waitForLine(pattern("failed"), 0)).toMatchObject({ line: { text: "FAILED without newline" } });
    expect(await watch.waitForLine(pattern("failed"), 0)).toMatchObject({ kind: "exited" });
    expect(f.listenerCount()).toBe(0);
  });
  it("distinguishes no-match exit, elapsed and cancellation without killing", async () => {
    const f = fake("nothing\n"); const watch = new JobLineWatch(f.job); f.finish();
    expect(await watch.waitForLine(pattern("ready"), 0)).toMatchObject({ kind: "exited" });
    const slow = fake(); const signal = new AbortController(); const waiting = new JobLineWatch(slow.job).waitForLine(pattern("ready"), 0, signal.signal);
    signal.abort(); expect(await waiting).toMatchObject({ kind: "aborted" }); expect(slow.job.exited()).toBeNull();
  });
  it("drops excess unread lines and reports how many", async () => {
    const f = fake(Array.from({ length: WATCH_MAX_LINES + 50 }, (_, n) => `line ${n}\n`).join("") + "DONE\n");
    expect(await new JobLineWatch(f.job).waitForLine(pattern("^done$"), 0)).toMatchObject({ kind: "matched", dropped: 51 });
  });
  it("discards oversized lines across chunks instead of inventing a match", async () => {
    const f = fake(); const watch = new JobLineWatch(f.job);
    f.emit("x".repeat(WATCH_MAX_LINE_CHARS + 1)); f.emit("ready\nready\n");
    const result = await watch.waitForLine(pattern("^ready$"), 0);
    expect(result).toMatchObject({ kind: "matched", dropped: 1, line: { text: "ready" } });
    expect(JSON.stringify(result).length).toBeLessThan(1024);
  });
});

it("retains unread error lines after a ready wait elapses and consumes only through the match", async () => {
  vi.useFakeTimers(); const f = fake("npm ERR! failed\nnext ready\n"); const watch = new JobLineWatch(f.job);
  const pending = watch.waitForLine(pattern("^ready$"), 20);
  await vi.advanceTimersByTimeAsync(20);
  expect(await pending).toMatchObject({kind:"elapsed"});
  const next = watch.waitForLine(pattern("err"), 20);
  await vi.advanceTimersByTimeAsync(20);
  expect(await next).toMatchObject({kind:"matched",line:{text:"npm ERR! failed"}});
  expect(await watch.waitForLine(pattern("next ready"),20)).toMatchObject({kind:"matched"});
  f.finish();
});

describe("reviewed fixed-width regex syntax", () => {
  it.each([
    ["(ready|error)", "ERROR"], ["\\bready\\b", "ready!"], ["\\Bready\\B", "xreadyx"],
    ["[(]", "("], ["[()+*?{}|]", "*"], ["\\x41", "A"], ["^\\sok$", " ok"],
    ["port \\d", "port 4"], ["^\\w$", "a"],
  ])("accepts bounded %s", (raw, text) => {
    const result = compileWatchPattern(raw); expect(result.ok).toBe(true);
    if (result.ok) expect(result.pattern.test(text)).toBe(true);
  });
  it.each(["(a+)+$", "((a))", "(a)(b)", "(?=a)", "(a)\\1", "port \\d+", "server.*ready", "^\\s*ok$"])("keeps unbounded or nested patterns refused: %s", raw => {
    const result = compileWatchPattern(raw); expect(result.ok).toBe(false);
    if (!result.ok && /[+*]/.test(raw)) expect(result.message).toMatch(/port.*\\d.*server\|ready/);
  });
});

it("evaluates each completed line just once per active wait", async () => {
  const f = fake("first\n");
  const watch = new JobLineWatch(f.job);
  const target = pattern("ready");
  const evaluations = vi.spyOn(target, "test");
  const waiting = watch.waitForLine(target, 0);
  for (const chunk of ["second\n", "rea", "dy\n"]) {
    f.emit(chunk);
    await Promise.resolve();
  }
  expect(await waiting).toMatchObject({ kind: "matched" });
  expect(evaluations.mock.calls.map(([text]) => text)).toEqual(["first", "second", "ready"]);
});

import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

// Test local source; the red phase points at an independently transpiled,
// otherwise unchanged upstream artifact.
const source = process.env.W401_SDK_FIXTURE;
const artifact = source ? pathToFileURL(join(source, "index.mjs")).href : new URL("../dist/index.js", import.meta.url).href;
const sdk: typeof import("./index.js") = source ? await import(/* @vite-ignore */ artifact) : await import("./index.js");
const peer = fileURLToPath(new URL("../test/serial-sidecar.mjs", import.meta.url));
const upstreamPeer = process.env.W401_UPSTREAM_PEER ?? fileURLToPath(new URL("../test/fake-sidecar.mjs", import.meta.url));
const agents: InstanceType<typeof sdk.AtomicAgent>[] = [];
function agent(options: Record<string, unknown> = {}, binary = peer) {
  const value = new sdk.AtomicAgent({ binary, ...options });
  agents.push(value);
  return value;
}
afterEach(async () => { await Promise.allSettled(agents.splice(0).map(a => a.close(500))); vi.unstubAllEnvs(); });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
const userEvents = (result: { events: Array<{ type: string; payload: unknown }> }) => result.events
  .filter(e => e.type === "user_message").map(e => (e.payload as { text: string }).text);
async function entered(run: { events: AsyncIterable<unknown> }) {
  const iterator = run.events[Symbol.asyncIterator]();
  await iterator.next();
  return iterator;
}

describe("W40.1 turn ownership", () => {
  it("R1 permits redundant secret removal and keeps every inherited marker variant authoritative", async () => {
    await expect(agent({ env: { ATOMIC_AGENT_API_KEY: undefined, atomic_agent_token: undefined } }).ping()).resolves.toMatchObject({ ok: true });
    for (const key of ["ATOMIC_AGENT_TOOL_CHILD", "atomic_agent_tool_child", "Atomic_Agent_Tool_Child"]) {
      for (const value of ["", "0", "1"]) {
        vi.stubEnv(key, value);
        try {
          const a = agent({ env: { [key]: undefined, ATOMIC_AGENT_API_KEY: undefined, ATOMIC_AGENT_TOKEN: undefined } });
          await expect(a.ping()).rejects.toMatchObject({ code: "tool_child" });
          expect(Reflect.get(Reflect.get(a, "connection"), "child")).toBeNull();
        } finally { vi.unstubAllEnvs(); }
      }
    }
  });

  it.each(["ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_TOKEN", "atomic_agent_api_key", "Atomic_Agent_Token"])("R1 rejects explicit stdio launch-secret forwarding before spawn: %s", async key => {
    const a = agent({ env: { [key]: "inert-explicit-review-sentinel" } });
    await expect(a.ping()).rejects.toMatchObject({ code: "invalid_options" });
    expect(Reflect.get(Reflect.get(a, "connection"), "child")).toBeNull();
  });

  it("R1 ignores post-cancel data while still awaiting ACK before the next dispatch", async () => {
    const approval = vi.fn(() => false);
    const thread = await agent({ env: { W401_CANCEL_ACK_WAIT: "1" }, onApprovalRequest: approval }).startThread();
    const stop = new AbortController();
    const first = thread.runStreamed("gate-late", { signal: stop.signal });
    await entered(first);
    const streamed: Array<{ type: string; payload: unknown }> = [];
    const drained = (async () => { for await (const event of first.events) streamed.push(event); })();
    const next = thread.run("after");
    stop.abort();
    await vi.waitFor(async () => expect(await thread.getSession()).toMatchObject({ turns: 1, sends: 1, cancels: 1 }));
    // The response was emitted, but the explicit ACK gate still holds ownership.
    expect(await thread.getSession()).toMatchObject({ sends: 1 });
    await thread.steer("release-cancel");
    const result = await first.result; await drained;
    expect(result.reason).toBe("cancelled"); expect(result.finalResponse).toBe("");
    const late = (events: Array<{ type: string; payload: unknown }>) => events.filter(event => {
      const payload = event.payload as { text?: string; approvalId?: string };
      return payload.text?.startsWith("late ") || payload.approvalId === "late-approval";
    });
    expect(late(result.events)).toEqual([]); expect(late(streamed)).toEqual([]);
    expect(approval).not.toHaveBeenCalled();
    expect(userEvents(await next)).toEqual(["after"]);
    expect(await thread.getSession()).toMatchObject({ sends: 2, cancels: 1 });
  });

  it("R1 skips a scheduled approval callback invalidated before its microtask starts", async () => {
    const states: boolean[] = [];
    const approval = vi.fn((_request, { signal }: { signal: AbortSignal }) => { states.push(signal.aborted); return false; });
    const thread = await agent({ onApprovalRequest: approval, limits: { maxApprovalHandlers: 1 } }).startThread();
    const stop = new AbortController();
    const run = thread.runStreamed("approval-delayed", { signal: stop.signal });
    for await (const event of run.events) if (event.type === "approval_request") stop.abort();
    expect((await run.result).reason).toBe("cancelled");
    expect(approval).not.toHaveBeenCalled();
    expect((await thread.getSession() as { answers: unknown[] }).answers).toEqual([]);
    expect((await thread.run("approval")).finalResponse).toBe("denied");
    expect(states).toEqual([false]); // The skipped callback released its slot.
  });

  it("never invokes approval callbacks for a prompt without its owning session", async () => {
    const approval = vi.fn(() => false);
    const thread = await agent({ onApprovalRequest: approval }).startThread();
    await expect(thread.run("approval-unowned")).rejects.toMatchObject({ code: "protocol_error" });
    expect(approval).not.toHaveBeenCalled();
    expect((await thread.getSession() as { answers: unknown[] }).answers).toEqual([]);
  });

  it.each(["serial", "upstream"])("isolates two concurrent runs and one approval with the %s peer", async mode => {
    const gate = deferred<boolean>();
    const approval = vi.fn(() => gate.promise);
    const a = agent({ onApprovalRequest: approval }, mode === "upstream" ? (upstreamPeer ?? peer) : peer);
    const thread = await a.startThread();
    const first = thread.run(mode === "upstream" ? "needs approval" : "approval");
    const second = thread.run("hello");
    await vi.waitFor(() => expect(approval).toHaveBeenCalled(), { timeout: 5000 });
    const callbacksBeforeAnswer = approval.mock.calls.length;
    gate.resolve(false);
    const [one, two] = await Promise.all([first, second]);
    expect(callbacksBeforeAnswer).toBe(1);
    expect(userEvents(one)).toEqual([mode === "upstream" ? "needs approval" : "approval"]);
    expect(userEvents(two)).toEqual(["hello"]);
  });

  it("answers a duplicated approval ID only once and never forwards persistent grants", async () => {
    const approval = vi.fn(() => ({ approved: true, grant: "always" }));
    const a = agent({ onApprovalRequest: approval });
    const thread = await a.startThread();
    const result = await thread.run("approval-duplicate");
    const state = await thread.getSession() as { answers: unknown[] };
    expect(approval).toHaveBeenCalledOnce();
    expect(state.answers).toEqual([{ approvalId: "approval-0", approved: false }]);
    expect(result.finalResponse).toBe("denied");
  });

  it("denies absent and rejected approval handlers once", async () => {
    for (const options of [{}, { onApprovalRequest: () => { throw new Error("fixture"); } }]) {
      const thread = await agent(options).startThread();
      expect((await thread.run("approval-duplicate")).finalResponse).toBe("denied");
      expect((await thread.getSession() as { answers: unknown[] }).answers).toHaveLength(1);
    }
  });

  it("aborts a client-queued run without sending cancel or stopping its predecessor", async () => {
    const thread = await agent().startThread();
    const first = thread.runStreamed("gate");
    await entered(first);
    const abort = new AbortController();
    const second = thread.run("after", { signal: abort.signal });
    const settled = second.then(() => "resolved", error => error.name);
    abort.abort();
    await vi.waitFor(async () => expect(await Promise.race([settled, Promise.resolve("pending")])).toBe("AbortError"));
    expect(await thread.getSession()).toMatchObject({ sends: 1, cancels: 0 });
    await thread.steer("release");
    expect((await first.result).reason).toBe("reply");
  });

  it("serializes start_session replacement and refuses stale handles without crossing events", async () => {
    const a = agent();
    const old = await a.startThread();
    const first = old.runStreamed("gate");
    await entered(first);
    const replacement = a.startThread();
    const stale = old.run("stale").then(() => "resolved", error => error.code);
    await old.steer("release");
    expect((await first.result).reason).toBe("reply");
    const next = await replacement;
    expect(await stale).toBe("thread_replaced");
    expect(userEvents(await next.run("after"))).toEqual(["after"]);
    await expect(old.run("stale")).rejects.toMatchObject({ code: "thread_replaced" });
  });

  it("awaits cancel acknowledgement before dispatching the next turn", async () => {
    const thread = await agent({ env: { W401_CANCEL_DELAY: "80" } }).startThread();
    const abort = new AbortController();
    const first = thread.runStreamed("gate", { signal: abort.signal });
    await entered(first);
    abort.abort();
    await thread.steer("release");
    const second = thread.runStreamed("gate");
    await first.result;
    await entered(second);
    await new Promise(resolve => setTimeout(resolve, 120));
    await thread.steer("release");
    expect((await second.result).reason).toBe("reply");
  });

  it.each([["closed-error", "invalid_params", "Invalid request parameters."], ["unknown-error", "handler_failed", "The request failed."]])("preserves closed errors without reflecting remote text: %s", async (prompt, code, message) => {
    const thread = await agent().startThread();
    const error = await thread.run(prompt!).catch(e => e);
    expect(error).toBeInstanceOf(sdk.AtomicAgentError);
    expect(error.code).toBe(code);
    expect(error.message).toBe(message);
    expect(JSON.stringify(error)).not.toContain("private-fixture-token");
  });

  it.each(["binary", "cwd"])("closes synchronous launch errors without leaking %s values", async field => {
    const a = agent({ [field]: "private-fixture-token\0/sidecar.js" });
    const error = await a.ping().catch(e => e);
    expect(error).toBeInstanceOf(sdk.SidecarExitedError);
    expect(error.message).not.toContain("private-fixture-token");
    await expect(a.ping()).rejects.toBe(error);
  });

  it("refuses marked child launch before spawn, even if env tries to clear the marker", async () => {
    vi.stubEnv("ATOMIC_AGENT_TOOL_CHILD", "1");
    const a = agent({ env: { ATOMIC_AGENT_TOOL_CHILD: undefined } });
    await expect(a.ping()).rejects.toMatchObject({ code: "tool_child" });
  });
});

describe("W40.1 bounded SDK ownership", () => {
  it.each(["ping", "close", "close-throw", "args-close", "env-coercion", "marker"])("R2 owns spawn before caller reentry and leaves no child after normal close: %s", async mode => {
    const parent = resolve(tmpdir());
    const fixture = mkdtempSync(join(parent, "sdk-spawn-owner-"));
    const log = join(fixture, "children.ndjson"); writeFileSync(log, "");
    const childPids = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => (JSON.parse(line) as { pid: number }).pid);
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const binary = fileURLToPath(new URL("../test/spawn-sidecar.mjs", import.meta.url));
    let nested: Promise<unknown> | undefined;
    let reads = 0; let coercions = 0; let argReads = 0;
    let a: InstanceType<typeof sdk.AtomicAgent>;
    let c: InstanceType<typeof sdk.SidecarConnection>;
    const env = { W401_CHILD_START_LOG: log, get W401_REENTRY() {
      reads++;
      if (mode === "env-coercion") return { toString() { coercions++; nested = a.close(); return "fixture"; } } as unknown as string;
      if (mode === "marker") vi.stubEnv("atomic_agent_tool_child", "0");
      if (!["args-close", "marker"].includes(mode) && reads === 1) nested = (mode === "ping" ? a.ping() : a.close()).catch(error => error);
      if (mode === "close-throw") throw new Error("private-getter-token/path");
      return "fixture";
    } };
    if (mode === "args-close") {
      const args: string[] = [];
      args[Symbol.iterator] = function* () { argReads++; nested = c.close(); return undefined; };
      c = new sdk.SidecarConnection({ binary, args, env });
    } else {
      a = new sdk.AtomicAgent({ binary, env });
      c = Reflect.get(a, "connection");
    }
    const tracked = new Set<number>();
    try {
      const outcome = await (mode === "args-close" ? c.request("ping", {}) : a!.ping()).catch(error => error);
      await nested;
      const child = Reflect.get(c, "child"); if (child?.pid) tracked.add(child.pid);
      childPids().forEach(pid => tracked.add(pid));
      await (mode === "args-close" ? c.close() : a!.close());
      expect.soft(reads).toBe(1); expect.soft(coercions).toBe(0);
      expect.soft(argReads).toBe(mode === "args-close" ? 1 : 0);
      if (mode === "ping") {
        expect.soft(outcome).toMatchObject({ ok: true });
        expect.soft(await nested).toMatchObject({ code: "invalid_options" });
        expect.soft(childPids()).toHaveLength(1);
      } else {
        expect.soft(outcome).toBeInstanceOf(sdk.SdkError);
        expect.soft(outcome).toMatchObject(mode === "env-coercion" ? { code: "invalid_options", message: "Invalid SDK options or request parameters." }
          : mode === "marker" ? { code: "tool_child", message: "SDK sidecar launch is unavailable in agent tool children." }
          : { code: "closed", message: "AtomicAgent is closed." });
        expect.soft(Reflect.get(c, "child")).toBeNull();
        expect.soft(childPids()).toHaveLength(0);
      }
      expect.soft([...tracked].filter(alive)).toEqual([]);
    } finally {
      await c.close().catch(() => {});
      const child = Reflect.get(c, "child"); if (child?.pid) tracked.add(child.pid);
      childPids().forEach(pid => tracked.add(pid));
      for (const pid of tracked) if (alive(pid)) process.kill(pid, "SIGTERM");
      await vi.waitFor(() => expect([...tracked].filter(alive)).toEqual([]));
      if (dirname(fixture) !== parent) throw new Error("Unexpected spawn fixture directory");
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it.each(["close", "capacity"])("R1 rechecks transport state after serialization hooks: %s", async mode => {
    const c = new sdk.SidecarConnection({ binary: peer, args: [], limits: { maxPendingRequests: 1, requestTimeoutMs: 100 } });
    let nested: Promise<unknown> | undefined;
    let outcome = "pending";
    try {
      void c.request("approval_response", { toJSON() {
        nested = mode === "close" ? c.close() : c.request("ping", {}).catch(error => error.code);
        return { approvalId: "reentrant", approved: false };
      } }).then(() => { outcome = "forwarded"; }, error => { outcome = error.code; });
      await vi.waitFor(() => expect(outcome).toBe(mode === "close" ? "closed" : "request_limit"));
      if (mode === "capacity") expect(await nested).toBe("request_limit");
    } finally { await c.close(500); }
  });

  it("R1 validates the serialized approval payload once, without a hook or getter TOCTOU", async () => {
    const c = new sdk.SidecarConnection({ binary: peer, args: [] });
    try {
      for (const [field, value] of [["grant", "always"], ["grantHost", "fixture.example"]]) {
        const toJSON = vi.fn(() => ({ approvalId: "forbidden", approved: true, [field!]: value }));
        const outcome = await c.request("approval_response", { toJSON }).then(() => "forwarded", error => error.code);
        const state = await c.request<{ answers: unknown[] }>("get_session", {});
        expect({ outcome, answers: state.answers }).toEqual({ outcome: "invalid_options", answers: [] });
        expect(toJSON).toHaveBeenCalledOnce();
      }
      const decision: Record<string, unknown> = { approvalId: "once", approved: false };
      let calls = 0;
      const pending = c.request("approval_response", { toJSON() {
        return ++calls === 1 ? decision : { approvalId: "once", approved: true, grant: "always" };
      } });
      decision.approved = true; decision.grant = "always";
      await pending;
      expect(calls).toBe(1);
      let reads = 0;
      await c.request("approval_response", { approvalId: "getter", get approved() { reads++; return false; } });
      expect(reads).toBe(1);
      expect((await c.request<{ answers: unknown[] }>("get_session", {})).answers).toEqual([
        { approvalId: "once", approved: false }, { approvalId: "getter", approved: false },
      ]);
    } finally { await c.close(500); }
  });

  it.each(["oversized", "cyclic"])("denies an unserializable or oversized approval decision once: %s", async kind => {
    const answer: Record<string, unknown> = {}; answer.self = answer;
    const thread = await agent({ limits: { maxFrameBytes: 1024 }, onApprovalRequest: () => kind === "oversized"
      ? { approved: true, reason: "x".repeat(2048) } : { approved: true, answer } }).startThread();
    expect((await thread.run("approval")).finalResponse).toBe("denied");
    expect((await thread.getSession() as { answers: unknown[] }).answers).toEqual([{ approvalId: "approval-0", approved: false }]);
  });

  it("gives the owned sidecar a bounded shutdown opportunity after a fatal frame", async () => {
    const a = agent({ limits: { maxFrameBytes: 1024 } });
    const thread = await a.startThread();
    const child = Reflect.get(Reflect.get(a, "connection"), "child");
    await expect(thread.run("malformed")).rejects.toMatchObject({ code: "protocol_error" });
    await a.close(1000);
    expect(child.exitCode).toBe(0);
  });

  it("returning a queued stream drops only that operation", async () => {
    const thread = await agent().startThread();
    const first = thread.runStreamed("gate");
    await entered(first);
    const second = thread.runStreamed("after");
    const settled = second.result.catch(error => error.name);
    await second.events[Symbol.asyncIterator]().return!();
    await vi.waitFor(async () => expect(await Promise.race([settled, Promise.resolve("pending")])).toBe("AbortError"));
    expect(await thread.getSession()).toMatchObject({ sends: 1, cancels: 0 });
    await thread.steer("release");
    expect((await first.result).reason).toBe("reply");
  });

  it("returning an active stream cancels once and releases the next owner", async () => {
    const thread = await agent().startThread();
    const first = thread.runStreamed("gate");
    const iterator = await entered(first);
    const next = thread.run("after");
    await iterator.return!();
    expect((await first.result).reason).toBe("cancelled");
    expect((await next).finalResponse).toBe("after");
    expect(await thread.getSession()).toMatchObject({ sends: 2, cancels: 1 });
  });

  it.each(["buffer", "history"])("enforces the %s byte budget independently of the event count", async kind => {
    const thread = await agent({ limits: kind === "buffer" ? { maxBufferedEventBytes: 300 } : { maxRunEventBytes: 400 } }).startThread();
    const run = thread.runStreamed("overflow-events");
    if (kind === "history") {
      const drain = (async () => { for await (const event of run.events) void event; })();
      await expect(drain).rejects.toMatchObject({ code: "event_limit" });
    }
    await expect(run.result).rejects.toMatchObject({ code: "event_limit" });
    expect((await thread.run("after")).finalResponse).toBe("after");
  });

  it("rejects an oversized queued prompt before it can retain or dispatch it", async () => {
    const thread = await agent({ limits: { maxFrameBytes: 1024 } }).startThread();
    const first = thread.runStreamed("gate");
    await entered(first);
    const outcome = thread.run("x".repeat(2048)).then(() => "resolved", error => error.code);
    await vi.waitFor(async () => expect(await Promise.race([outcome, Promise.resolve("pending")])).toBe("protocol_error"));
    expect(await thread.getSession()).toMatchObject({ sends: 1, cancels: 0 });
    await thread.steer("release");
    await first.result;
  });

  it("expires an unanswered request and rejects later calls with the same closed error", async () => {
    const a = agent({ env: { W401_IGNORE_PING: "1" }, limits: { requestTimeoutMs: 1000 } });
    await a.startThread();
    const error = await a.ping().catch(e => e);
    expect(error.code).toBe("request_timeout");
    await expect(a.ping()).rejects.toBe(error);
  });

  it("invalidates a late approval and bounds callbacks that ignore cancellation", async () => {
    const gate = deferred<boolean>();
    const callback = vi.fn(() => gate.promise);
    const a = agent({ onApprovalRequest: callback, limits: { maxApprovalHandlers: 1 } });
    const thread = await a.startThread();
    const abort = new AbortController();
    const first = thread.run("approval", { signal: abort.signal });
    await vi.waitFor(() => expect(callback).toHaveBeenCalledOnce());
    abort.abort();
    expect((await first).reason).toBe("cancelled");
    // The outstanding user promise still occupies its single slot.
    expect((await thread.run("approval")).finalResponse).toBe("denied");
    expect(callback).toHaveBeenCalledOnce();
    gate.resolve(true);
    await new Promise(resolve => setImmediate(resolve));
    expect((await thread.getSession() as { answers: unknown[] }).answers).toEqual([{ approvalId: "approval-1", approved: false }]);
  });

  it("closing settles active and queued streams without orphaning their result promises", async () => {
    const a = agent();
    const thread = await a.startThread();
    const first = thread.runStreamed("gate");
    await entered(first);
    const second = thread.run("after");
    const results = Promise.allSettled([first.result, second]);
    await a.close(500);
    const settled = await results;
    expect(settled[1]).toMatchObject({ status: "rejected", reason: { code: "closed" } });
    const active = settled[0]!;
    expect(["cancelled", "closed"]).toContain(active.status === "fulfilled" ? active.value.reason : active.reason.code);
    await expect(thread.getSession()).rejects.toMatchObject({ code: "closed" });
  });

  it.each(["large-frame", "malformed"])("fails closed on %s and settles queued work", async prompt => {
    const a = agent({ limits: { maxFrameBytes: 1024 } });
    const thread = await a.startThread();
    const one = thread.run(prompt).catch(e => e);
    const two = thread.run("after").catch(e => e);
    const errors = await Promise.all([one, two]);
    expect(errors.map(e => e.code)).toEqual(["protocol_error", "protocol_error"]);
    expect(JSON.stringify(errors)).not.toContain("private-fixture-token");
  });

  it.each(["overflow-events", "overflow-history"])("bounds %s and cancels before the next dispatch", async prompt => {
    const thread = await agent({ limits: { maxBufferedEvents: 4, maxRunEvents: 12 } }).startThread();
    if (prompt === "overflow-events") {
      const run = thread.runStreamed(prompt);
      await expect(run.result).rejects.toMatchObject({ code: "event_limit" });
      await expect(run.events[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: "event_limit" });
    } else await expect(thread.run(prompt)).rejects.toMatchObject({ code: "event_limit" });
    expect((await thread.run("after")).finalResponse).toBe("after");
  });

  it("rejects excess queued work while its active turn remains usable", async () => {
    const thread = await agent({ limits: { maxQueuedRuns: 1 } }).startThread();
    const first = thread.runStreamed("gate");
    await entered(first);
    const queued = thread.run("after");
    const excess = thread.run("excess");
    await expect(excess).rejects.toMatchObject({ code: "queue_limit" });
    await thread.steer("release");
    await first.result;
    expect((await queued).finalResponse).toBe("after");
  });

  it("bounds unanswered requests and invalidates the process on overflow", async () => {
    const a = agent({ env: { W401_IGNORE_PING: "1" }, limits: { maxPendingRequests: 2, requestTimeoutMs: 200 } });
    const all = await Promise.allSettled([a.ping(), a.ping(), a.ping()]);
    expect(all.every(r => r.status === "rejected")).toBe(true);
    expect(all.map(r => r.status === "rejected" ? r.reason.code : null)).toContain("request_limit");
  });

  it("bounds stderr bytes and does not append diagnostics to closed exit errors", async () => {
    const thread = await agent().startThread();
    const error = await thread.run("exit").catch(e => e);
    expect(error).toBeInstanceOf(sdk.SidecarExitedError);
    expect(error.exitCode).toBe(3);
    expect(Buffer.byteLength(error.stderr ?? "")).toBeLessThanOrEqual(8192);
    expect(error.message).not.toContain("private-fixture-token");
    expect(JSON.stringify(error)).not.toContain("private-fixture-token");
  });

  it("retains at most 8 KiB of multibyte stderr, and releases it on exit", async () => {
    const a = agent();
    const thread = await a.startThread();
    const run = thread.runStreamed("stderr-live");
    await entered(run);
    const connection = Reflect.get(a, "connection");
    await vi.waitFor(() => expect(Buffer.byteLength(Reflect.get(connection, "stderrTail"))).toBeGreaterThan(0));
    expect(Buffer.byteLength(Reflect.get(connection, "stderrTail"))).toBeLessThanOrEqual(8192);
    await thread.steer("release");
    await run.result;
    await a.close(500);
    expect(Buffer.byteLength(Reflect.get(connection, "stderrTail"))).toBe(0);
  });
});

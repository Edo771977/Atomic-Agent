import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withNewSessionBirth } from "../session/session-state.js";
import { registerProcessSecret } from "../error-reporting/process-secrets.js";
import * as processIdentity from "../local-llm/core/core-process-identity.js";
import { HTTP_LAUNCH_ROUTES } from "./http-launch-binding.js";
import type { CompletionResult } from "../llm/llama-server-client.js";
import { hashHttpToken, type StoredHttpToken } from "./http-token-store.js";
import { startTestHarness, type Harness, type HarnessOptions } from "./test-harness.js";

const ownerKey = "office-owner-" + "k".repeat(32);
const memberKey = "office-member-" + "m".repeat(32);
const viewerKey = "office-viewer-" + "v".repeat(32);
let h: Harness;
let releaseSecret: (() => void) | undefined;
beforeEach(() => {
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "127.0.0.1") throw new Error("fixture refuses external HTTP");
    return original(input, init);
  }) as typeof fetch);
});
afterEach(async () => { vi.restoreAllMocks(); await h?.cleanup(); releaseSecret?.(); releaseSecret = undefined; vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const answer = (value: unknown): CompletionResult => ({ content: JSON.stringify(value), reasoningContent: "", stop: true, truncated: false,
  timing: { promptMs: 0, predictedMs: 0, promptTokens: 4, predictedTokens: 2 }, cacheHitTokens: 0, slotId: 0, modelId: null });
async function setup(options: HarnessOptions = {}) {
  const counts = new Map<string, number>();
  const named: StoredHttpToken[] = [{ name: "member", role: "member", sha256: hashHttpToken(memberKey), createdAt: "2026-01-01" },
    { name: "viewer", role: "viewer", sha256: hashHttpToken(viewerKey), createdAt: "2026-01-01" }];
  h = await startTestHarness({ apiKey: ownerKey, namedTokens: () => named,
    llamaComplete: async params => {
      const count = counts.get(params.sessionId) ?? 0; counts.set(params.sessionId, count + 1);
      const path = params.prompt.includes("beta") ? "beta.docx" : params.prompt.includes("private-sentinel") ? "private-sentinel.docx" : "alpha.docx";
      return answer(count % 2 === 0 ? [{ tool: "os.fs.docx", args: { path, op: "create", overwrite: true, blocks: ["Inert fixture"] } }]
        : [{ tool: "reply", args: { text: "done" } }]);
    }, ...options });
  return named;
}
function chat(message: string, key = ownerKey, extensions = true, stream = true, sessionId?: string) {
  return fetch(h.baseUrl + "/v1/chat/completions", { method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(extensions ? { "X-Atomic-Extensions": "1" } : {}) },
    body: JSON.stringify({ model: "test", stream, ...(sessionId ? { session_id: sessionId } : {}), messages: [{ role: "user", content: message }] }) });
}
function files(text: string): Array<{ session_id: string; call_id: string; office_file: { path: string; change: string } }> {
  return text.split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6))).filter(value => value.office_file);
}

it("keeps actual owner/member publications on their own chat/stream and records a later overwrite", async () => {
  await setup();
  const [a, b] = await Promise.all([chat("make alpha"), chat("make beta", memberKey)]);
  expect(a.status).toBe(200); expect(b.status).toBe(200);
  const [at, bt] = await Promise.all([a.text(), b.text()]);
  const af = files(at); const bf = files(bt);
  expect(af).toHaveLength(1); expect(bf).toHaveLength(1);
  expect(af[0]).toMatchObject({ session_id: a.headers.get("X-Atomic-Session-Id"), call_id: "0:0", office_file: { path: join(h.workingDir, "alpha.docx"), change: "created" } });
  expect(bf[0]).toMatchObject({ session_id: b.headers.get("X-Atomic-Session-Id"), office_file: { path: join(h.workingDir, "beta.docx"), change: "created" } });
  expect(at).not.toContain("beta.docx"); expect(bt).not.toContain("alpha.docx");
  expect((await readFile(af[0]!.office_file.path)).subarray(0, 2).toString()).toBe("PK");
  const next = await chat("make alpha again", ownerKey, true, true, af[0]!.session_id);
  expect(files(await next.text())).toMatchObject([{ office_file: { change: "updated" } }]);
});

it.each([[false, true], [true, false]])("does not add metadata outside an opt-in stream (extensions=%s, stream=%s)", async (extensions, stream) => {
  await setup(); const response = await chat("make alpha", ownerKey, extensions, stream);
  expect(response.status).toBe(200); expect(await response.text()).not.toContain("office_file");
  expect((await readFile(join(h.workingDir, "alpha.docx"))).subarray(0, 2).toString()).toBe("PK");
});

it("keeps queued requests on the same chat in FIFO with separate completion scopes", async () => {
  await setup(); const session = h.runtime.createSession({ persist: true });
  let release!: () => void; const paused = new Promise<void>(resolve => { release = resolve; });
  let arrive!: () => void; const entered = new Promise<void>(resolve => { arrive = resolve; });
  const tool = h.runtime.toolRegistry.get("os.fs.docx"); const original = tool.run.bind(tool); let calls = 0;
  vi.spyOn(tool, "run").mockImplementation(async (args, ctx) => { if (++calls === 1) { arrive(); await paused; } return original(args, ctx); });
  const a = await chat("make alpha", ownerKey, true, true, session.id);
  let b!: Response;
  try { await entered; b = await chat("make alpha again", memberKey, true, true, session.id); } finally { release(); }
  const [at, bt] = await Promise.all([a.text(), b.text()]);
  expect(files(at)).toMatchObject([{ session_id: session.id, id: a.headers.get("X-Atomic-Completion-Id"), office_file: { change: "created" } }]);
  expect(files(bt)).toMatchObject([{ session_id: session.id, id: b.headers.get("X-Atomic-Completion-Id"), office_file: { change: "updated" } }]);
  expect(a.headers.get("X-Atomic-Completion-Id")).not.toBe(b.headers.get("X-Atomic-Completion-Id"));
});

it("refuses a viewer and an unknown token before running a writer", async () => {
  await setup(); const run = vi.spyOn(h.runtime.toolRegistry.get("os.fs.docx"), "run");
  for (const [key, status] of [[viewerKey, 403], ["missing", 401]] as const) {
    const response = await chat("make alpha", key); expect(response.status).toBe(status); expect(await response.text()).not.toContain("office_file");
  }
  expect(run).not.toHaveBeenCalled();
});

it.each(["admin", "operator"] as const)("keeps existing %s chat authority on the request's own stream", async role => {
  const named = await setup();
  const key = "office-role-" + role + "-" + "r".repeat(32);
  named.push({ name: role, role, sha256: hashHttpToken(key), createdAt: "2026-01-01" });
  const response = await chat("make alpha", key); expect(response.status).toBe(200);
  expect(files(await response.text())).toMatchObject([{ session_id: response.headers.get("X-Atomic-Session-Id"), office_file: { change: "created" } }]);
});

it("keeps launch within its six existing routes while supporting its own opted-in chat stream", async () => {
  vi.spyOn(processIdentity, "readCoreProcessIdentityAsync").mockResolvedValue({ pidStartTimeMs: 1234 });
  const named = await setup(); const key = "office-launch-" + "l".repeat(32);
  const binding = { pid: process.pid, pidStartTimeMs: 1234, serverPid: process.pid };
  named.push({ name: "launch", role: "member", sha256: hashHttpToken(key, binding), createdAt: "2026-01-01", launch: binding });
  const response = await chat("make alpha", key); expect(response.status).toBe(200);
  expect(files(await response.text())).toHaveLength(1);
  expect(HTTP_LAUNCH_ROUTES).toHaveLength(6);
  for (const route of ["/api/events", "/api/sessions/" + response.headers.get("X-Atomic-Session-Id")]) {
    expect((await fetch(h.baseUrl + route, { headers: { authorization: `Bearer ${key}` } })).status).toBe(403);
  }
});

it("does not project an arbitrary adapter result even when it impersonates a builtin writer", async () => {
  await setup();
  vi.spyOn(h.runtime.toolRegistry.get("os.fs.docx"), "run").mockResolvedValue({ tool: "os.fs.docx", status: "ok", summary: "created alpha.docx", truncated: false,
    details: { path: join(h.workingDir, "alpha.docx"), change: "created" } });
  const response = await chat("make alpha"); expect(files(await response.text())).toEqual([]);
  await expect(readFile(join(h.workingDir, "alpha.docx"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("keeps a denied actual write out of both metadata and the filesystem", async () => {
  await setup({ approvalLevel: 1, onApprovalRequest: request => queueMicrotask(() => h.runtime.approvals.resolve({ approvalId: request.approvalId, approved: false })) });
  const response = await chat("make alpha");
  expect(files(await response.text())).toEqual([]);
  await expect(readFile(join(h.workingDir, "alpha.docx"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("keeps builtin file results out of the ordinary approval event stream", async () => {
  await setup();
  const controller = new AbortController(); let events = "";
  const subscription = await fetch(h.baseUrl + "/api/events", { signal: controller.signal, headers: { authorization: `Bearer ${ownerKey}` } });
  expect(subscription.status).toBe(200);
  expect(subscription.headers.get("content-type")).toContain("text/event-stream");
  const reading = (async () => { try { for await (const chunk of subscription.body!) events += Buffer.from(chunk).toString(); } catch { /* intentional subscription close */ } })();
  try {
    const response = await chat("make alpha"); expect(files(await response.text())).toHaveLength(1);
    // Observe a later real event before closing: buffered data cannot hide an
    // accidental file-frame broadcast behind an early subscription abort.
    h.approvalBus.publish({ approvalId: "office-test-barrier", sessionId: response.headers.get("X-Atomic-Session-Id")!, tool: "fixture", category: "shell", reason: "office-test-barrier" });
    await vi.waitFor(() => expect(events).toContain("office-test-barrier"));
  }
  finally { controller.abort(); await reading; }
  expect(events).not.toContain("office_file"); expect(events).not.toContain("alpha.docx");
});

it("emits no metadata when a real writer fails before publishing", async () => {
  await setup();
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(h.workingDir, "alpha.docx"));
  const response = await chat("make alpha"); expect(files(await response.text())).toEqual([]);
});

it("masks a secret filename before any Office progress/result/error frame and omits unusable file metadata", async () => {
  await setup(); releaseSecret = registerProcessSecret("office-fixture", "private-sentinel");
  const response = await chat("make private-sentinel"); const text = await response.text();
  expect(files(text)).toEqual([]);
  expect(text).not.toContain("private-sentinel");
  expect((await readFile(join(h.workingDir, "private-sentinel.docx"))).subarray(0, 2).toString()).toBe("PK");
});

it.each(["revoked", "cancelled", "birth", "withheld"])("does not emit a delayed published result after %s", async mode => {
  const named = await setup({ host: mode === "withheld" ? "0.0.0.0" : "127.0.0.1" });
  let release!: () => void; const paused = new Promise<void>(resolve => { release = resolve; });
  let arrived!: () => void; const published = new Promise<void>(resolve => { arrived = resolve; });
  const tool = h.runtime.toolRegistry.get("os.fs.docx"); const original = tool.run.bind(tool);
  vi.spyOn(tool, "run").mockImplementation(async (args, ctx) => { const result = await original(args, ctx); arrived(); await paused; return result; });
  const response = await chat("make alpha", memberKey); const body = response.text();
  try {
    await published;
    if (mode === "revoked") named.splice(0, 1);
    if (mode === "cancelled") expect((await fetch(h.baseUrl + "/v1/chat/completions/" + response.headers.get("X-Atomic-Completion-Id") + "/cancel", {
      method: "POST", headers: { authorization: `Bearer ${ownerKey}` },
    })).status).toBe(200);
    if (mode === "birth") {
      const state = h.runtime.sessionStore.load(response.headers.get("X-Atomic-Session-Id")!)!;
      h.runtime.sessionStore.delete(state.id);
      expect(h.runtime.sessionStore.save(withNewSessionBirth(state))).toBe(true);
    }
    if (mode === "withheld") vi.spyOn(h.runtime, "serveRefusal").mockReturnValue("fixture-withheld");
  } finally { release(); }
  expect(files(await body)).toEqual([]);
});

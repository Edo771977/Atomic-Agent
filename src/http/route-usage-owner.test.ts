import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { SessionStore } from "../session/session-store.js";
import { createEmptySessionState } from "../session/session-state.js";
import { readCoreProcessIdentityAsync } from "../local-llm/core/core-process-identity.js";
import { createHttpServer, type HttpServerHandle } from "./http-server.js";
import { createUsageHandler } from "./route-usage.js";
import { createApprovalEventsHandler } from "./route-approval.js";
import { addHttpToken, createHttpTokenSource, removeHttpToken } from "./http-token-store.js";
import { HTTP_ROLES, scopeForRoute } from "./http-scopes.js";
import { HTTP_LAUNCH_ROUTES } from "./http-launch-binding.js";
import type { ApprovalRequest } from "../approval/approval-gate.js";

// OS ACL behavior has its own native tests; this matrix exercises the real
// persisted registry, auth/router, handler and SSE over loopback HTTP.
vi.mock("../config/windows-acl.js", () => ({ hasOwnerOnlyWindowsAcl: () => true, restrictWindowsAcl: () => true }));

const KEY = "SyntheticOwnerUsageFixtureCredential";
const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const headers = (key = KEY) => ({ authorization: `Bearer ${key}` });
async function fixture(apiKey: string | null = KEY) {
  const dir = mkdtempSync(join(tmpdir(), "usage-route-owner-")); cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); cleanup.push(() => sessions.close());
  sessions.save(createEmptySessionState({ id: "ordinary", workingDir: dir }));
  sessions.save(createEmptySessionState({ id: "private", workingDir: dir, incognito: sessions.newIncognitoMark() }));
  const tokens = HTTP_ROLES.map(role => { const added = addHttpToken(dir, role, role); if (!added.ok) throw new Error(added.error); return { role, ...added }; });
  const config = vi.fn(() => ({ paths: { stateDir: dir } }));
  const history = vi.fn(() => ({ version: 1 as const, days: {} }));
  const providers = vi.fn(() => ({ providers: [] }));
  const today = vi.fn(() => "2026-11-12");
  const runtime = { get config() { return config(); }, sessionStore: sessions,
    approvals: { isPending: () => true, canGrantAlways: () => false } };
  const server = await createHttpServer({ runtime: runtime as never, host: "127.0.0.1", port: 0, apiKey,
    unauthenticated: apiKey === null, namedTokens: createHttpTokenSource(dir), routes: [
      { method: "GET", path: "/api/usage", handler: createUsageHandler({ readHistory: history, providers, today }) },
      { method: "GET", path: "/api/events", handler: createApprovalEventsHandler() },
    ] });
  cleanup.push(() => server.close());
  return { dir, server, base: `http://127.0.0.1:${server.port}`, tokens, config, history, providers, today };
}

it("declares the global report owner-only and leaves the launch six-route allowlist unchanged", () => {
  expect(scopeForRoute("GET", "/api/usage")).toBe("owner");
  expect(HTTP_LAUNCH_ROUTES).toHaveLength(6);
  expect(HTTP_LAUNCH_ROUTES).not.toContain("GET /api/usage");
});

it("denies all four named roles before touching history, config or metadata, regardless of chat query", async () => {
  const f = await fixture();
  for (const token of f.tokens) for (const session of ["ordinary", "private", "unknown"]) for (const days of ["bad", "all"]) {
    const res = await fetch(`${f.base}/api/usage?days=${days}&session_id=${session}`, { headers: headers(token.token) });
    expect(res.status, `${token.role}/${session}`).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "insufficient_scope" } });
  }
  for (const read of [f.history, f.config, f.providers, f.today]) expect(read).not.toHaveBeenCalled();
  const own = await fetch(`${f.base}/api/usage`, { headers: headers() });
  expect(own.status).toBe(200); expect(await own.json()).toMatchObject({ days: [] });
  expect(f.history).toHaveBeenCalledOnce();
  expect(removeHttpToken(f.dir, "admin").ok).toBe(true);
  const revoked = await fetch(`${f.base}/api/usage`, { headers: headers(f.tokens.find(t => t.role === "admin")!.token) });
  expect(revoked.status).toBe(401); await revoked.arrayBuffer();
  expect(f.history).toHaveBeenCalledOnce();
});

it("denies a real live launch token and an unauthenticated listener without reading history", async () => {
  const f = await fixture();
  const identity = await readCoreProcessIdentityAsync(process.pid);
  expect(identity.pidStartTimeMs).toBeGreaterThan(0);
  const launched = addHttpToken(f.dir, "launch", "member", () => new Date(),
    { pid: process.pid, pidStartTimeMs: identity.pidStartTimeMs!, serverPid: process.pid });
  if (!launched.ok) throw new Error(launched.error);
  const res = await fetch(`${f.base}/api/usage`, { headers: headers(launched.token) });
  expect(res.status).toBe(403); await res.arrayBuffer();
  for (const read of [f.history, f.config, f.providers, f.today]) expect(read).not.toHaveBeenCalled();
  const open = await fixture(null);
  const unknown = await fetch(`${open.base}/api/usage`);
  expect(unknown.status).toBe(403); await unknown.arrayBuffer();
  for (const read of [open.history, open.config, open.providers, open.today]) expect(read).not.toHaveBeenCalled();
});

it("keeps two real SSE transports isolated and revokes a named stream without affecting the owner", async () => {
  const f = await fixture(); const token = f.tokens.find(t => t.role === "operator")!;
  const a = new AbortController(); const b = new AbortController();
  cleanup.push(() => { a.abort(); b.abort(); });
  const open = async (server: HttpServerHandle, key: string, signal: AbortSignal) => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/events`, { headers: headers(key), signal });
    expect(res.status).toBe(200); return res.body!.getReader();
  };
  const owner = await open(f.server, KEY, a.signal); const member = await open(f.server, token.token, b.signal);
  const publish = (id: string, sessionId: string) => f.server.approvalBus.publish({ approvalId: id, sessionId,
    category: "shell_dangerous", reason: id, tool: "fixture.inspect" } satisfies ApprovalRequest);
  // Both streams are established before events; hidden/unknown cards are
  // sent only to owner, followed by a public sentinel for the named stream.
  publish("private-card", "private"); publish("unknown-card", "unknown"); publish("public-card", "ordinary");
  const readThrough = async (reader: ReadableStreamDefaultReader<Uint8Array>, sentinel: string) => {
    let text = ""; while (!text.includes(sentinel)) { const r = await reader.read(); if (r.done) break; text += new TextDecoder().decode(r.value); } return text;
  };
  const [ownText, namedText] = await Promise.all([readThrough(owner, "public-card"), readThrough(member, "public-card")]);
  expect(ownText).toContain("private-card"); expect(ownText).toContain("unknown-card");
  expect(namedText).not.toContain("private-card"); expect(namedText).not.toContain("unknown-card");
  expect(removeHttpToken(f.dir, token.role).ok).toBe(true);
  publish("after-revocation", "ordinary");
  expect((await member.read()).done).toBe(true);
  expect(await readThrough(owner, "after-revocation")).toContain("after-revocation");
  const denied = await fetch(`${f.base}/api/usage`, { headers: headers(token.token) });
  expect(denied.status).toBe(401); await denied.arrayBuffer();
  expect(f.history).not.toHaveBeenCalled(); a.abort(); b.abort();
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { addHttpToken, createHttpTokenSource, hashHttpToken, httpTokensPath, readHttpTokens, removeHttpToken } from "./http-token-store.js";
import { httpCommand } from "../cli/http-command.js";
import { launchCommand } from "../cli/launch-command.js";
import { authorizeRequest, identifyCaller } from "./scoped-auth.js";
import { createHttpLaunchMonitor } from "./http-launch-binding.js";

// ACL application is covered by the existing Windows credential-store tests.
vi.mock("../config/windows-acl.js", () => ({ hasOwnerOnlyWindowsAcl: () => true, restrictWindowsAcl: () => {} }));

vi.mock("../local-llm/core/core-process-identity.js", () => ({
  readCoreProcessIdentityAsync: vi.fn(async () => ({ pidStartTimeMs: 1234 })),
  readCoreProcessIdentity: vi.fn(() => ({ pidStartTimeMs: 1234 })),
}));
import { readCoreProcessIdentityAsync } from "../local-llm/core/core-process-identity.js";

const dirs: string[] = [];
afterEach(() => { vi.mocked(readCoreProcessIdentityAsync).mockResolvedValue({ pidStartTimeMs: 1234 }); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "atag-launch-token-")); dirs.push(dir);
  const binding = { pid: process.pid, pidStartTimeMs: 1234, serverPid: process.pid };
  const result = addHttpToken(dir, "launch-fixture", "member", () => new Date(), binding);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("fixture token unavailable");
  return { dir, binding, ...result, source: createHttpTokenSource(dir) };
}

it.each(["serve", "launch"])("%s startup removes dead launch entries but preserves live launches and ordinary tokens", async startup => {
  const f = fixture();
  expect(addHttpToken(f.dir, "dead", "member", () => new Date(), { ...f.binding, pid: 2147483647 }).ok).toBe(true);
  expect(addHttpToken(f.dir, "ordinary", "viewer").ok).toBe(true);
  if (startup === "serve") createHttpTokenSource(f.dir);
  else await launchCommand(["codex", "--print-env"], { stateDir: () => f.dir, env: {}, findBinary: () => null,
    findServe: async () => null, write: () => {}, writeErr: () => {} });
  const read = readHttpTokens(f.dir);
  expect(read.ok && read.tokens.map(t => t.name)).toEqual(["launch-fixture", "ordinary"]);
});

it("token listing labels launch metadata even when the name does not start with launch", async () => {
  const f = fixture();
  expect(addHttpToken(f.dir, "client", "member", () => new Date(), f.binding).ok).toBe(true);
  let output = "";
  expect(await httpCommand(["tokens", "list"], { stateDir: () => f.dir, write: text => { output += text; } })).toBe(0);
  expect(output.split("\n").find(line => line.startsWith("client"))).toContain("[launch]");
  expect(output).not.toContain(f.token);
});

it("revocation while initial identity is pending wins and heartbeats use only the verified cache", async () => {
  const f = fixture();
  let finish!: (identity: { pidStartTimeMs: number }) => void;
  const monitor = createHttpLaunchMonitor({ readIdentity: () => new Promise(resolve => { finish = resolve; }) });
  const pending = identifyCaller(f.token, "owner", f.source, monitor);
  await Promise.resolve();
  expect(removeHttpToken(f.dir, f.entry.name)).toEqual({ ok: true });
  finish({ pidStartTimeMs: 1234 });
  expect(await pending).toBeNull();
});

it("persists only a digest with the launch process and target server binding, and revokes it", async () => {
  const f = fixture();
  expect(f.source()[0]).toMatchObject({ launch: f.binding });
  expect(f.token).toMatch(/^atag_[\w-]{43}$/);
  expect(readFileSync(httpTokensPath(f.dir), "utf8")).not.toContain(f.token);
  expect(removeHttpToken(f.dir, f.entry.name)).toEqual({ ok: true });
  expect(await identifyCaller(f.token, "owner", f.source)).toBeNull();
});
it("a legacy server sharing the registry cannot authenticate the launch bearer as an ordinary member", async () => {
  const f = fixture();
  expect(f.entry.sha256).not.toBe(hashHttpToken(f.token));
  const stripped = f.source().map(({ launch: _ignored, ...entry }) => entry);
  expect(await identifyCaller(f.token, "owner", () => stripped)).toBeNull();
});

it.each(["different", "unknown"] as const)("rejects a dead/reused/unverifiable launch process (%s), even with a cached registry", async state => {
  const f = fixture(); expect(await identifyCaller(f.token, "owner", f.source)).not.toBeNull();
  vi.mocked(readCoreProcessIdentityAsync).mockResolvedValue(state === "different" ? { pidStartTimeMs: 9999 } : {});
  expect(await identifyCaller(f.token, "owner", f.source)).toBeNull();
});

it("rejects a token on a different serve and refuses malformed binding metadata", async () => {
  const f = fixture();
  const raw = JSON.parse(readFileSync(httpTokensPath(f.dir), "utf8"));
  raw.tokens[0].launch = { ...f.binding, serverPid: process.pid + 1 };
  writeFileSync(httpTokensPath(f.dir), JSON.stringify(raw));
  expect(await identifyCaller(f.token, "owner", f.source)).toBeNull();
  raw.tokens[0].launch = { ...f.binding, pidStartTimeMs: "unknown" };
  writeFileSync(httpTokensPath(f.dir), JSON.stringify(raw));
  expect(f.source()).toEqual([]);
});

it("grants only the client v1 routes; operator, other chat and read routes stay forbidden", async () => {
  const f = fixture();
  for (const [route, scope, expected] of [
    ["GET /v1/models", "read", true], ["POST /v1/messages", "chat", true],
    ["POST /v1/messages/count_tokens", "chat", true], ["POST /v1/responses", "chat", true],
    ["POST /v1/chat/completions", "chat", true], ["POST /v1/chat/completions/{completion_id}/cancel", "chat", true],
    ["GET /api/sessions", "read", false], ["POST /api/complete", "chat", false],
    ["POST /api/approval/resolve", "decide", false], ["PATCH /api/config", "admin", false],
    ["GET /api/secrets", "owner", false], ["POST /api/import/facts", "owner", false],
    ["POST /api/http/tokens", "owner", false],
  ] as const) {
    const req = { headers: { authorization: `Bearer ${f.token}` }, socket: {} };
    const res = { writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn() };
    expect(await authorizeRequest(req as never, res as never, { apiKey: "owner", namedTokens: f.source, route, scope }), route).toBe(expected);
  }
});

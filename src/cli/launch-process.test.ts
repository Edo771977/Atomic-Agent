import { spawn as nodeSpawn, spawnSync, type SpawnOptions } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { launchCommand, runChild } from "./launch-command.js";
import { issueLaunchToken } from "./launch-token.js";
import { createHttpTokenSource } from "../http/http-token-store.js";
import { authorizeRequest, identifyCaller } from "../http/scoped-auth.js";
import { HTTP_LAUNCH_ROUTES } from "../http/http-launch-binding.js";
import { parseArgs } from "./serve-args.js";
import { INTERNAL_ENV_NAMES } from "../config/env-settings.js";
import { findReusableServe, verifyLaunchServe, startLaunchServe, serveAcceptsKey } from "./launch-serve.js";

// Exercise real processes and token storage; ACL mechanics have separate coverage.
vi.mock("../config/windows-acl.js", () => ({ hasOwnerOnlyWindowsAcl: () => true, restrictWindowsAcl: () => {} }));
const dirs: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

it.each(["named", "picked"])("%s launch: real client, six routes, filtered descendant and revocation", async (mode) => {
  const dir = mkdtempSync(join(tmpdir(), "launch-real-child-")); dirs.push(dir);
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", dir);
  const file = join(dir, "child-result.json");
  const admitted = join(dir, "admitted");
  const owner = "launch-owner-fixture-never-in-child";
  const source = createHttpTokenSource(dir); let issued = "";
  let admission: ReturnType<typeof identifyCaller> | undefined;
  const probe = `const e=process.env; process.stdout.write(JSON.stringify({owner:!!e.ATOMIC_AGENT_API_KEY,provider:!!e.OPENAI_API_KEY,token:/^atag_/.test(e.ATOMIC_AGENT_TOKEN||''),ownerAlias:!!e.OWNER_ALIAS,providerAlias:!!e.PROVIDER_ALIAS,setting:e.SAFE_CLIENT_SETTING,telemetry:e.CODEX_DISABLE_TELEMETRY}))`;
  const script = `const {spawnSync}=require('node:child_process');const {existsSync,writeFileSync}=require('node:fs');const timer=setInterval(()=>{if(!existsSync(${JSON.stringify(admitted)}))return;clearInterval(timer);const r=spawnSync(process.execPath,['-e',${JSON.stringify(probe)}],{encoding:'utf8'});writeFileSync(process.argv[1],r.stdout);},10);`;
  const server = createServer((req, res) => {
    const route = `${req.method} ${decodeURI(req.url!)}`;
    void authorizeRequest(req, res, { apiKey: owner, namedTokens: source, route,
      scope: route === "GET /v1/models" ? "read" : route === "GET /api/config" ? "admin" : "chat",
    }).then(ok => { if (ok) { res.writeHead(200); res.end("ok"); } });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing fixture port");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
  const status = await launchCommand([...(mode === "named" ? ["opencode"] : []), "--", "-e", script, file], {
    stateDir: () => dir, cwd: () => dir, env: { ...process.env, ATOMIC_AGENT_API_KEY: owner, OPENAI_API_KEY: "provider-secret", OWNER_ALIAS: owner, PROVIDER_ALIAS: "provider-secret", SAFE_CLIENT_SETTING: "kept", CODEX_DISABLE_TELEMETRY: "1" },
    isTTY: () => true, ask: async () => "opencode", write: () => {},
    findBinary: () => process.execPath, resolveKey: () => ({ key: owner }),
    findServe: async () => ({ baseUrl, port: address.port, pid: process.pid, started: false }), checkKey: async () => true, verifyServe: async () => true,
    issueToken: (state, pid) => { const result = issueLaunchToken(state, pid); if (result.ok) issued = result.token; return result; },
    spawn: ((cmd: string, args: readonly string[], options: SpawnOptions) => {
      expect(issued).not.toBe(owner); expect(issued).toMatch(/^atag_/);
      expect(JSON.stringify(args)).not.toContain(issued); expect(JSON.stringify(args)).not.toContain(owner);
      admission = (async () => {
        const caller = await identifyCaller(issued, owner, source);
        expect(HTTP_LAUNCH_ROUTES).toHaveLength(6);
        for (const route of [...HTTP_LAUNCH_ROUTES, "GET /api/config", "GET /api/sessions", "POST /api/approvals"]) {
          const [method, path] = route.split(" ") as [string, string];
          const response = await fetch(baseUrl + path, { method, headers: { authorization: `Bearer ${issued}` } });
          expect(response.status, route).toBe(HTTP_LAUNCH_ROUTES.includes(route) ? 200 : 403);
          await response.text();
        }
        writeFileSync(admitted, "ready"); return caller;
      })();
      expect(options?.env?.ATOMIC_AGENT_API_KEY).toBeUndefined();
      return nodeSpawn(cmd, args, options);
    }) as unknown as typeof nodeSpawn,
    writeErr: () => {},
  });
  expect(status).toBe(0);
  expect(await admission).toMatchObject({ role: "member", launch: true });
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ owner: false, provider: false, token: true, ownerAlias: false, providerAlias: false, setting: "kept", telemetry: "1" });
  expect(source()).toEqual([]); expect(await identifyCaller(issued, owner, source)).toBeNull();
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

it("a token's real launch process cannot be resurrected after it exits", async () => {
  const child = spawnSync(process.execPath, ["-e", ""], { encoding: "utf8" });
  expect(child.status).toBe(0);
  const source = () => [{ name: "dead-launch", role: "member" as const, sha256: "", createdAt: "", launch: { pid: child.pid, pidStartTimeMs: 1, serverPid: process.pid } }];
  // A matching digest still cannot authenticate a dead process.
  const { hashHttpToken } = await import("../http/http-token-store.js");
  expect(await identifyCaller("atag_" + "D".repeat(43), "owner", () => source().map(t => ({ ...t, sha256: hashHttpToken("atag_" + "D".repeat(43), t.launch) })))).toBeNull();
});

it("ATOMIC_AGENT_TOKEN is internal and never selects the owner key", () => {
  vi.stubEnv("ATOMIC_AGENT_API_KEY", ""); vi.stubEnv("ATOMIC_AGENT_TOKEN", "atag_" + "I".repeat(43));
  expect(INTERNAL_ENV_NAMES.get("ATOMIC_AGENT_TOKEN")).toMatch(/internal|launch/);
  expect(parseArgs([])).toMatchObject({ apiKey: null });
});

it.skipIf(process.platform !== "win32")("a Windows shim cannot expand the launch token into argv", async () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-shim-")); dirs.push(dir);
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", dir);
  const output = join(dir, "argv.json"), script = join(dir, "client.cjs"), shim = join(dir, "client.cmd");
  const secret = "atag_" + "W".repeat(43);
  writeFileSync(script, "require('node:fs').writeFileSync(process.env.LAUNCH_OUTPUT,JSON.stringify(process.argv.slice(2)))");
  writeFileSync(shim, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  const result = await runChild(shim, { env: { ATOMIC_AGENT_TOKEN: secret }, args: ["%ATOMIC_AGENT_TOKEN%"], secretEnv: ["ATOMIC_AGENT_TOKEN"] }, { ...process.env, LAUNCH_OUTPUT: output }, nodeSpawn, () => {});
  expect(result).toBe(0);
  expect(readFileSync(output, "utf8")).not.toContain(secret);
  expect(JSON.parse(readFileSync(output, "utf8"))).toEqual(["%ATOMIC_AGENT_TOKEN%"]);
});

it.skipIf(process.platform !== "win32")("starts a real launch-owned Windows serve with the existing owner ingress", async () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-real-serve-")); dirs.push(dir);
  const children: ReturnType<typeof nodeSpawn>[] = [];
  const closed: Promise<void>[] = [];
  const key = "launch-real-serve-owner-fixture";
  try {
    const started = await startLaunchServe(dir, dir, { apiKey: key, readyTimeoutMs: 45_000,
      env: { ...process.env, ATOMIC_AGENT_OFFLINE: "1", ATOMIC_AGENT_ANALYTICS: "off" },
      spawn: ((_cmd: string, args: string[], options: SpawnOptions) => {
        const child = nodeSpawn(process.execPath, ["--import", import.meta.resolve("tsx"), join(process.cwd(), "src/cli/index.ts"), ...args.slice(args.indexOf("serve"))], options);
        children.push(child); closed.push(new Promise(resolve => { child.once("exit", () => resolve()); child.once("error", () => resolve()); }));
        return child;
      }) as unknown as typeof nodeSpawn,
    });
    expect("error" in started).toBe(false);
    if ("error" in started) return;
    expect(await serveAcceptsKey(started.baseUrl, key)).toBe(true);
    expect((await fetch(started.baseUrl + "/v1/models")).status).toBe(401);
    expect(started.started).toBe(true);
    const reused = await findReusableServe(dir, dir);
    expect(reused).toMatchObject({ pid: started.pid, port: started.port, started: false });
    expect(reused && await verifyLaunchServe(reused)).toBe(true);
  } finally { for (const child of children) child.kill("SIGTERM"); await Promise.all(closed); }
}, 60_000);

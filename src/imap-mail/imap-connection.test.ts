import { EventEmitter } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import type { TLSSocket } from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseImapConnectionConfig } from "../config/imap-connection-config.js";
import { ImapConnectionError, verifyImapConnection, type ImapConnectionDependencies } from "./imap-connection.js";

const raw = { host: "imap.example.test", user: "operator@example.test", credentialKey: "IMAP_MAIN_PASSWORD" };
const secret = "synthetic-imap-password-never-in-reports";
const config = () => parseImapConnectionConfig(raw);
function fixture(extra: ImapConnectionDependencies = {}) {
  const socket = Object.assign(new EventEmitter(), { authorized: true, destroy: vi.fn(), write: vi.fn((_data: string) => {
    queueMicrotask(() => socket.emit("data", Buffer.from("A1 OK authenticated\r\n"))); return true;
  }) });
  const read = vi.fn(() => ({ ok: true as const, value: secret }));
  const connect = vi.fn(() => {
    queueMicrotask(() => { socket.emit("secureConnect"); socket.emit("data", Buffer.from("* OK server\r\n")); });
    return socket as unknown as TLSSocket;
  });
  const controller = new AbortController(); const allows = vi.fn(() => true);
  const deps: ImapConnectionDependencies = { isOperator: () => true, offline: () => false, credentials: { read }, connect, ...extra };
  return { socket, read, connect, controller, policy: { allows, signal: controller.signal }, deps };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("protected IMAP connection prerequisite", () => {
  it("uses only a protected credential reference and verified TLS, then closes without mailbox reads", async () => {
    const f = fixture(); await verifyImapConnection(config(), f.policy, f.deps);
    expect(f.read).toHaveBeenCalledExactlyOnceWith("IMAP_MAIN_PASSWORD");
    expect(f.connect).toHaveBeenCalledExactlyOnceWith({ host: raw.host, port: 993, servername: raw.host, rejectUnauthorized: true, minVersion: "TLSv1.2" });
    expect(f.socket.write).toHaveBeenCalledExactlyOnceWith(`A1 LOGIN "${raw.user}" "${secret}"\r\n`);
    expect(f.socket.destroy).toHaveBeenCalledOnce();
    expect(f.socket.listenerCount("data")).toBe(0);
  });
  it.each([{ tls: false }, { tls: "true" }, { starttls: true }, { port: 143 }, { password: secret }, { passwordEnv: "INHERITED_PASSWORD" }, { credentialKey: "ATOMIC_AGENT_API_KEY" }])("rejects plaintext or credential escape config %j without echoing its values", change => {
    let error: unknown;
    try { parseImapConnectionConfig({ ...raw, ...change }); } catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(Error); expect(String(error)).not.toContain(secret);
  });
  it("refuses cloned or unvalidated configuration before reading credentials", async () => {
    const f = fixture(); await expect(verifyImapConnection({ ...config() }, f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.read).not.toHaveBeenCalled(); expect(f.connect).not.toHaveBeenCalled();
  });
  it("refuses a child even with an owner bearer before credential access", async () => {
    const f = fixture({ isOperator: () => false });
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toThrow("IMAP connection refused or unavailable");
    expect(f.read).not.toHaveBeenCalled(); expect(f.connect).not.toHaveBeenCalled();
  });
  it("refuses a host-marked worker through its private admission policy", async () => {
    const f = fixture(); f.policy.allows.mockReturnValue(false);
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.read).not.toHaveBeenCalled(); expect(f.connect).not.toHaveBeenCalled();
  });
  it("checks exact configured host/port admission before connecting", async () => {
    const f = fixture(); f.policy.allows.mockImplementation(() => false);
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.policy.allows).toHaveBeenCalledWith(raw.host, 993); expect(f.connect).not.toHaveBeenCalled();
  });
  it("honors offline mode before loading a credential", async () => {
    const f = fixture({ offline: () => true });
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.read).not.toHaveBeenCalled(); expect(f.connect).not.toHaveBeenCalled();
  });
  it("rechecks offline after credential acquisition and before login", async () => {
    let offline = false; const f = fixture({ offline: () => offline });
    f.read.mockImplementation(() => { offline = true; return { ok: true, value: secret }; });
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.connect).not.toHaveBeenCalled();
    offline = false; const other = fixture({ offline: () => offline });
    other.connect.mockImplementation(() => { queueMicrotask(() => { offline = true; other.socket.emit("secureConnect"); other.socket.emit("data", Buffer.from("* OK server\r\n")); }); return other.socket as unknown as TLSSocket; });
    await expect(verifyImapConnection(config(), other.policy, other.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(other.socket.write).not.toHaveBeenCalled(); expect(other.socket.destroy).toHaveBeenCalled();
  });
  it("refuses unverified TLS before sending a credential", async () => {
    const f = fixture(); f.socket.authorized = false;
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.socket.write).not.toHaveBeenCalled();
  });
  it("ignores inherited password variables: missing protected credential is a refusal", async () => {
    vi.stubEnv("IMAP_MAIN_PASSWORD", secret);
    const f = fixture({ credentials: { read: () => ({ ok: true, value: null }) } });
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toBeInstanceOf(ImapConnectionError);
    expect(f.connect).not.toHaveBeenCalled();
  });
  it("bounds greeting bytes and discards server text instead of reporting it", async () => {
    const f = fixture(); f.connect.mockImplementation(() => { queueMicrotask(() => { f.socket.emit("secureConnect"); f.socket.emit("data", Buffer.from(secret.repeat(500))); }); return f.socket as unknown as TLSSocket; });
    await expect(verifyImapConnection(config(), f.policy, f.deps)).rejects.toThrow(/^IMAP connection refused or unavailable$/);
    expect(f.socket.write).not.toHaveBeenCalled(); expect(f.socket.destroy).toHaveBeenCalled();
  });
  it("bounds connection time and cancels before an invisible request can wait forever", async () => {
    vi.useFakeTimers(); const f = fixture(); f.connect.mockImplementation(() => f.socket as unknown as TLSSocket);
    const result = verifyImapConnection(config(), f.policy, f.deps).catch(error => error);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await result).toBeInstanceOf(ImapConnectionError); expect(f.socket.destroy).toHaveBeenCalledOnce();
  });
  it("aborts a pending connection without sending login", async () => {
    const f = fixture(); f.connect.mockImplementation(() => f.socket as unknown as TLSSocket);
    const result = verifyImapConnection(config(), f.policy, f.deps).catch(error => error); f.controller.abort();
    expect(await result).toBeInstanceOf(ImapConnectionError); expect(f.socket.write).not.toHaveBeenCalled();
  });
  it("keeps credentials and raw TLS/vault errors out of logs, traces and reports", async () => {
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const out = vi.spyOn(process.stdout, "write"); const err = vi.spyOn(process.stderr, "write");
    for (const extra of [{ connect: () => { throw Error(secret); } }, { credentials: { read: () => { throw Error(secret); } } }]) {
      const f = fixture(extra);
      const failure = await verifyImapConnection(config(), f.policy, f.deps).catch(error => error as Error);
      expect(String(failure)).not.toContain(secret); expect(JSON.stringify(failure)).not.toContain(secret);
    }
    expect(logs.every(log => log.mock.calls.length === 0)).toBe(true); expect(out).not.toHaveBeenCalled(); expect(err).not.toHaveBeenCalled();
  });
  it("rejects a real plaintext peer without exposing a LOGIN credential", async () => {
    let received = Buffer.alloc(0);
    const sockets: import("node:net").Socket[] = [];
    const server = createServer(socket => { sockets.push(socket); socket.on("error", () => {}); socket.on("data", bytes => { received = Buffer.concat([received, bytes]); }); socket.end("* OK plaintext\r\n"); });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const f = fixture(); const { connect: _fake, ...deps } = f.deps;
      const target = parseImapConnectionConfig({ ...raw, host: "127.0.0.1", port: (server.address() as AddressInfo).port });
      await expect(verifyImapConnection(target, f.policy, deps)).rejects.toBeInstanceOf(ImapConnectionError);
      expect(received.includes(Buffer.from(secret))).toBe(false); expect(received.includes(Buffer.from("LOGIN"))).toBe(false);
    } finally { for (const socket of sockets) socket.destroy(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });
});

it("does not evaluate getters or echo a proxy exception from config", () => {
  const getter=vi.fn(()=>secret);const value={...raw};Object.defineProperty(value,"user",{get:getter});
  expect(()=>parseImapConnectionConfig(value)).toThrow("invalid protected IMAP connection settings");expect(getter).not.toHaveBeenCalled();
  const proxy=new Proxy({}, {ownKeys(){throw Error(secret)}});
  expect(()=>parseImapConnectionConfig(proxy)).toThrow("invalid protected IMAP connection settings");
});

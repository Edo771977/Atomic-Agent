import { isIP } from "node:net";
import { connect as tlsConnect, type ConnectionOptions, type TLSSocket } from "node:tls";
import { isImapConnectionConfig } from "../config/imap-connection-config.js";
import { SecretKeychain, type KeychainRead } from "../config/secret-store.js";
import { isOfflineNetwork } from "../llm/offline-network.js";
import { isVerifiedOperatorProcess } from "../sandbox/usage-operator-context.js";

export class ImapConnectionError extends Error {
  constructor() { super("IMAP connection refused or unavailable"); this.name = "ImapConnectionError"; }
}
export interface ImapConnectionPolicy {
  /** Host-owned admission: must deny workers and enforce the owning project's egress. No default allow. */
  allows(host: string, port: number): boolean;
  /** Host lifetime; abort on shutdown, policy/offline revocation or loss of scheduler ownership. */
  signal: AbortSignal;
}
export interface ImapConnectionDependencies {
  /** Host-only test seams, never taken from network/tool configuration. */
  isOperator?: () => boolean;
  offline?: () => boolean;
  credentials?: { read(name: string): KeychainRead };
  connect?: (options: ConnectionOptions) => TLSSocket;
}
const quote = (value: string): string => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/**
 * First #1719 slice: bounded implicit-TLS LOGIN probe, then close.
 * No mailbox read, IDLE, SMTP, public command transport, state write or runtime registration.
 */
export async function verifyImapConnection(config: unknown, policy: ImapConnectionPolicy, deps: ImapConnectionDependencies = {}): Promise<void> {
  const refuse = (): never => { throw new ImapConnectionError(); };
  if (!isImapConnectionConfig(config)) return refuse();
  const isOperator = deps.isOperator ?? isVerifiedOperatorProcess;
  const offline = deps.offline ?? isOfflineNetwork;
  const allowed = (): boolean => {
    try { return !policy.signal.aborted && isOperator() === true && !offline() && policy.allows(config.host, config.port) === true; }
    catch { return false; }
  };
  if (!allowed()) return refuse();
  let secret = "";
  try {
    // Keychain only in this slice. No process.env read/export and no dotenv fallback.
    const credentials = deps.credentials ?? new SecretKeychain(undefined, () => {});
    const read = credentials.read(config.credentialKey);
    if (!read.ok || typeof read.value !== "string" || !/^[\x20-\x7e]{1,4096}$/.test(read.value)) return refuse();
    secret = read.value;
    if (!allowed()) return refuse();
    await new Promise<void>((resolve, reject) => {
      let socket: TLSSocket | undefined;
      let settled = false;
      let secure = false;
      let stage: "greeting" | "login" = "greeting";
      let buffered = Buffer.alloc(0);
      let received = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (success = false) => {
        if (settled) return; settled = true;
        if (timer !== undefined) clearTimeout(timer);
        policy.signal.removeEventListener("abort", abort);
        secret = ""; buffered = Buffer.alloc(0);
        if (socket) {
          socket.removeListener("secureConnect", onSecure);
          socket.removeListener("data", onData);
          socket.removeListener("close", onClose);
          // Keep the fixed error sink until close; never expose raw TLS/server text.
          socket.destroy();
        }
        if (success) resolve(); else reject(new ImapConnectionError());
      };
      const abort = () => finish();
      const onClose = () => finish();
      const onSecure = () => {
        if (!allowed() || socket?.authorized !== true) { finish(); return; }
        secure = true;
      };
      const onData = (chunk: Buffer) => {
        try {
          if (settled) return;
          if (!secure || !allowed() || !Buffer.isBuffer(chunk) || received + chunk.length > 16_384) { finish(); return; }
          received += chunk.length;
          buffered = Buffer.concat([buffered, chunk]);
          for (;;) {
            const end = buffered.indexOf("\r\n");
            if (end < 0) { if (buffered.length > 4096) finish(); return; }
            if (end > 4096) { finish(); return; }
            const line = buffered.subarray(0, end).toString("latin1");
            buffered = buffered.subarray(end + 2);
            if (stage === "greeting") {
              if (!/^\* OK(?: |$)/i.test(line) || !allowed()) { finish(); return; }
              stage = "login";
              socket!.write(`A1 LOGIN ${quote(config.user)} ${quote(secret)}\r\n`);
              secret = "";
            } else if (/^A1 OK(?: |$)/i.test(line)) { finish(allowed()); return; }
            else if (!line.startsWith("* ") || /^\* BYE(?: |$)/i.test(line)) { finish(); return; }
          }
        } catch { finish(); }
      };
      policy.signal.addEventListener("abort", abort, { once: true });
      if (!allowed()) { finish(); return; }
      timer = setTimeout(abort, 30_000); timer.unref();
      try {
        socket = (deps.connect ?? tlsConnect)({ host: config.host, port: config.port,
          ...(isIP(config.host) ? {} : { servername: config.host }), rejectUnauthorized: true, minVersion: "TLSv1.2" });
        socket.on("error", abort);
        socket.once("close", onClose); socket.once("secureConnect", onSecure); socket.on("data", onData);
        if (policy.signal.aborted) finish();
      } catch { finish(); }
    });
  } catch { return refuse(); }
  finally { secret = ""; }
}

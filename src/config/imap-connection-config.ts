import { isIP } from "node:net";
import { ConfigValidationError } from "./config-validation-error.js";

/** Dormant IMAP login probe; no webhook/config-schema activation or SMTP. */
export interface ImapConnectionConfig {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly credentialKey: string;
  readonly tls: true;
}
const admitted = new WeakSet<object>();
const invalid = (): never => { throw new ConfigValidationError("imap", "invalid protected IMAP connection settings"); };
/** Reference-only credentials. No values or arbitrary environment variables in this config. */
function parseConfig(value: unknown): Readonly<ImapConnectionConfig> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return invalid();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const allowed = ["host", "port", "user", "credentialKey", "tls"];
  if (Reflect.ownKeys(value).some(k => typeof k !== "string" || !allowed.includes(k)) ||
      Object.values(descriptors).some(d => !("value" in d))) return invalid();
  const raw = Object.fromEntries(Object.entries(descriptors).map(([k, d]) => [k, d.value])) as Record<string, unknown>;
  const host = typeof raw.host === "string" ? raw.host.toLowerCase() : "";
  const dns = host.length <= 253 && host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  if (!host || (!isIP(host) && !dns) || raw.tls !== undefined && raw.tls !== true) return invalid();
  const port = raw.port ?? 993;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 || port === 143) return invalid();
  if (typeof raw.user !== "string" || !/^[\x20-\x7e]{1,320}$/.test(raw.user) || raw.user.trim() !== raw.user) return invalid();
  if (typeof raw.credentialKey !== "string" || !/^IMAP_[A-Z0-9_]{1,100}_PASSWORD$/.test(raw.credentialKey)) return invalid();
  const config = Object.freeze({ host, port, user: raw.user, credentialKey: raw.credentialKey, tls: true as const });
  admitted.add(config); return config;
}
/** Shapes and JSON copies are not validated connection authority. */
export function isImapConnectionConfig(value: unknown): value is Readonly<ImapConnectionConfig> {
  return value !== null && typeof value === "object" && admitted.has(value);
}

export function parseImapConnectionConfig(value: unknown): Readonly<ImapConnectionConfig> {
  try { return parseConfig(value); } catch { return invalid(); }
}

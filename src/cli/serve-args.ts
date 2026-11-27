/**
 * Command line surface for `atomic-agent serve` — the flag list, the
 * help text and the parse. Split out of `serve-command.ts` so the
 * command file stays about running a server rather than describing one.
 */

import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, unlinkSync, type Stats } from "node:fs";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

import { hasOwnerOnlyWindowsAcl } from "../config/windows-acl.js";

import { explicitKeyLengthError, MIN_EXPLICIT_KEY_LENGTH, validateExplicitKey } from "./serve-api-key-input.js";
import { normalizeTunnelHostname, type TunnelRequest } from "./cloudflared.js";

export interface ServeArgs {
  host: string;
  port: number;
  workingDir: string;
  /**
   * The key the operator gave (`--api-key`, `ATOMIC_AGENT_API_KEY`), or
   * `null` for none: serve then runs with its persisted key
   * (`resolveServeApiKey`), never without one.
   */
  apiKey: string | null;
  apiKeyFromEnvironment: boolean;
  apiKeyFromArgument: boolean;
  apiKeyFromStdin: boolean;
  deleteKeyFile?: () => string | undefined;
  noApproval: boolean;
  parentPid: number | null;
  noParentExit: boolean;
  reapOnly: boolean;
  /** ATO-625: open a Cloudflare tunnel to the webhook routes, or `null`. */
  tunnel: TunnelRequest | null;
  /** Refuse invisible approval prompts on a launch-owned serve. */
  refuseApprovals: boolean;
}

export const HELP =
  [
    "atomic-agent serve — start the OpenAI-compatible HTTP API and any enabled remote channels",
    "",
    "Usage:",
    "  atomic-agent serve [options]",
    "",
    "Options:",
    "  --host <h>          Listen host (default 127.0.0.1). A host other than loopback",
    "                      (0.0.0.0, a LAN address) needs a key you choose: serve refuses to start without one",
    "  --port <p>          Listen port (default 8787)",
    "  --cwd <dir>         Working directory for OS tools / sessions (default: cwd)",
    "  --api-key <k>       The bearer token required on all routes except /health",
    "                      and /panel (falls back to env ATOMIC_AGENT_API_KEY when the flag is omitted).",
    "                      Without either, serve uses the key in <state dir>/serve-api.key,",
    "                      generated on the first run: a key is always required, on loopback too.",
    "                      Explicit keys must be at least 16 characters. On a network host, an address",
    "                      that sends 10 wrong keys in a minute waits a minute",
    "  --api-key-file <path>  Read an explicit token from an owner-only file. The file is kept.",
    "                      The file itself cannot be a symlink. Its ancestor directories may be symlinks.",
    "                      Use a path whose directories you control.",
    "                      Leave ATOMIC_AGENT_API_KEY unset for a launch without the key in the environment.",
    "  --api-key-file-delete  Remove the explicit key file after reading it, before runtime startup.",
    "  --api-key-stdin     Read one newline-terminated key from stdin before startup, then close stdin.",
    "                      Cannot be combined with --api-key, --api-key-file or ATOMIC_AGENT_API_KEY.",
    "  --refuse-approvals  Refuse prompts when no approval presenter is available",
    "  --no-approval       Force approval level 5: auto-approve every dangerous tool call (dev / trusted use only)",
    "  --parent-pid <p>    Watch this pid instead of the actual parent (for spawners that double-fork)",
    "  --no-parent-exit    Keep running after the parent exits — the way to daemonise from a shell,",
    "                      including under nohup or with & disown (or ATOMIC_AGENT_SERVE_NO_PARENT_EXIT=1)",
    "  --reap              Sweep stranded servers from earlier runs, print what was found, and exit",
    "  --tunnel            Reach the webhooks from the internet through a Cloudflare quick tunnel",
    "                      (random https://….trycloudflare.com address, no account). Needs cloudflared",
    "                      on PATH and at least one webhook with a secret; only webhook deliveries",
    "                      are reachable through it. The main listener stays on this machine.",
    "  --tunnel-name <n>   Use your named Cloudflare tunnel <n> instead (cloudflared login done),",
    "  --tunnel-hostname <h>  with the public hostname routed to it, e.g. hooks.example.com",
    "",
    "Remote channels:",
    "  serve boots the same runtime the TUI does, so an enabled Telegram or Discord",
    "  channel — and every enabled swarm bot that has a token — runs in this process too.",
    "  This is how the bots keep answering with no TUI open; nothing here restarts the",
    "  process for you.",
    "  A channel is single-instance: the first process to start it takes a lockfile in the",
    "  state dir, and a second one reports that channel as 'already running in another",
    "  atomic-agent (pid N)' and stays down without retrying — the bot itself keeps working,",
    "  it is just served from the other process.",
    "",
    "Endpoints (authenticated unless noted):",
    "  POST /v1/chat/completions                OpenAI Chat Completions API (stream or sync)",
    "  POST /v1/chat/completions/{id}/cancel    Abort a streaming completion",
    "  POST /v1/messages                        Anthropic Messages API (Claude Code; stream or sync)",
    "  POST /v1/messages/count_tokens           Rough input token estimate for Anthropic clients",
    "  POST /v1/responses                       OpenAI Responses API (Codex, Agents SDK; stream or sync)",
    "  GET  /v1/models                          Single-model catalog",
    "  GET  /health                             Liveness + llama-server reachability (public)",
    "  GET  /api/capabilities                   Runtime wiring summary",
    "  GET|PATCH /api/config                    Read or merge-write the user config file",
    "  GET  /api/skills, GET /api/skills/{name} List or inspect installed skills",
    "  POST /api/skills/install, /uninstall     Manage installed skills",
    "  GET  /api/sessions, GET /api/sessions/{id}, DELETE /api/sessions/{id}",
    "  POST /api/sessions/{id}/archived         Archive or unarchive a chat: { archived: true|false }",
    "  GET  /api/sessions/{id}/export           The chat as a document: ?format=markdown|html|docx[&tools=0]",
    "  POST /api/sessions/{id}/resume           Continue a turn a restart cut off: { text } to send, or { release, text }",
    "  POST /api/sessions/{id}/trashed          Move a chat to Trash or out (hidden from search): { trashed: true|false }",
    "  POST /api/sessions/{id}/steer            Fold a message into the turn already running",
    "  GET  /api/sessions/{id}/steer            Steers a turn accepted but never delivered",
    "  DELETE /api/sessions/{id}/steer          Acknowledge those: ?through={seq} and/or ?discarded={n}",
    "  GET  /api/sessions/{id}/fusion/workers   Running fusion workers of this chat's fan-out",
    "  POST .../fusion/workers/{taskId}/stop|steer|escalate  Act on one of them",
    "  POST /api/approval/resolve               Resolve a pending approval",
    "  GET  /api/events                         SSE stream of pending approval requests",
    "  GET  /api/webhooks                       Webhook bindings, and their public addresses with --tunnel",
    "  POST /api/webhooks/{name}                Deliver a webhook (x-webhook-secret, or a signature per the binding's verify)",
  ].join("\n") + "\n";

function deleteReadKeyFile(path: string, opened: Stats): string | undefined {
  try {
    const current = lstatSync(path);
    if (!current.isFile() || current.nlink !== 1 || current.dev !== opened.dev || current.ino !== opened.ino) {
      return "--api-key-file-delete refused because the key file changed after reading";
    }
    unlinkSync(path);
    return undefined;
  } catch {
    return "--api-key-file-delete could not remove the key file";
  }
}

function readExplicitKey(path: string, deleteAfterRead: boolean): { key: string; remove?: () => string | undefined } | { error: string } {
  const permissions = { error: "--api-key-file must be an owner-only regular file (0600 or stricter on POSIX), without symlinks" };
  let fd: number | undefined;
  try {
    const entry = lstatSync(path);
    if (!entry.isFile()) return permissions;
    const windows = process.platform === "win32";
    fd = openSync(path, windows ? constants.O_RDONLY :
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const opened = fstatSync(fd);
    if (opened.nlink !== 1) return { error: "--api-key-file must not have additional hard links" };
    if (!opened.isFile() || entry.dev !== opened.dev || entry.ino !== opened.ino) return permissions;
    if (windows ? !hasOwnerOnlyWindowsAcl(path)
      : opened.uid !== process.getuid?.() || (opened.mode & 0o7177) !== 0) return permissions;
    const result = validateExplicitKey(readFileSync(fd, "utf8"), "--api-key-file");
    if ("error" in result || !deleteAfterRead) return result;
    return { ...result, remove: () => deleteReadKeyFile(path, opened) };
  } catch {
    return { error: "could not open --api-key-file as an owner-only file" };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function parseArgs(
  args: string[],
): ServeArgs | { help: true } | { error: string } {
  let host = "127.0.0.1";
  let port = 8787;
  let workingDir: string | null = null;
  let apiKey: string | null = null;
  let apiKeyProvided = false;
  let apiKeyFromStdin = false;
  let apiKeyFile: string | null = null;
  let deleteAfterRead = false;
  let noApproval = false;
  let parentPid: number | null = null;
  let noParentExit = process.env.ATOMIC_AGENT_SERVE_NO_PARENT_EXIT === "1";
  let reapOnly = false;
  let quickTunnel = false;
  let tunnelName: string | null = null;
  let tunnelHostname: string | null = null;
  let refuseApprovals = false;
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    switch (flag) {
      case "-h":
      case "--help":
        return { help: true };
      case "--host": {
        const value = args[++i];
        if (!value) return { error: `${flag} requires a value` };
        host = value;
        break;
      }
      case "--port": {
        const value = args[++i];
        const parsed = value ? Number.parseInt(value, 10) : NaN;
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 65535) {
          return { error: "--port expects an integer in 0..65535" };
        }
        port = parsed;
        break;
      }
      case "--cwd":
      case "--working-dir": {
        const value = args[++i];
        if (!value) return { error: `${flag} requires a value` };
        workingDir = resolve(value);
        break;
      }
      case "--api-key": {
        const value = args[++i];
        if (value === undefined) return { error: "--api-key requires a value" };
        if (value.length === 0) return { error: "--api-key needs a non-empty token" };
        apiKey = value;
        apiKeyProvided = true;
        break;
      }
      case "--api-key-file-delete":
        deleteAfterRead = true;
        break;
      case "--api-key-stdin":
        apiKeyFromStdin = true;
        break;
      case "--api-key-file": {
        const value = args[++i];
        if (!value || value.startsWith("--")) return { error: "--api-key-file requires a path" };
        apiKeyFile = resolve(value);
        break;
      }
      case "--refuse-approvals":
        refuseApprovals = true;
        break;
      case "--no-approval":
        noApproval = true;
        break;
      case "--parent-pid": {
        const value = args[++i];
        const pid = value ? Number.parseInt(value, 10) : NaN;
        // `0` and `1` would silently disable the watch rather than fail,
        // so a spawner that miscomputes a pid hears about it here.
        if (!Number.isInteger(pid) || pid < 2) {
          return { error: "--parent-pid expects a process id greater than 1" };
        }
        parentPid = pid;
        break;
      }
      case "--no-parent-exit":
        noParentExit = true;
        break;
      case "--reap":
        reapOnly = true;
        break;
      case "--tunnel":
        quickTunnel = true;
        break;
      case "--tunnel-name": {
        const value = args[++i];
        if (!value || value.startsWith("-")) return { error: `${flag} requires a value` };
        tunnelName = value;
        break;
      }
      case "--tunnel-hostname": {
        const value = args[++i];
        if (!value || value.startsWith("-")) return { error: `${flag} requires a value` };
        const host = normalizeTunnelHostname(value);
        if (!host) return { error: `${flag} expects a hostname such as hooks.example.com, got ${value}` };
        tunnelHostname = host;
        break;
      }
      default:
        return { error: `unknown flag: ${flag}` };
    }
  }
  if (deleteAfterRead && (apiKeyFile === null || reapOnly)) {
    return { error: "--api-key-file-delete requires --api-key-file on server startup" };
  }
  let deleteKeyFile: ServeArgs["deleteKeyFile"];
  if (apiKeyFromStdin && (apiKeyProvided || apiKeyFile !== null || process.env.ATOMIC_AGENT_API_KEY !== undefined)) {
    return { error: "--api-key-stdin cannot be combined with --api-key, --api-key-file or ATOMIC_AGENT_API_KEY" };
  }
  let apiKeyFromEnvironment = false;
  if (apiKeyFile !== null && apiKeyProvided) {
    return { error: "use either --api-key or --api-key-file" };
  }
  if (apiKeyFile !== null && !reapOnly) {
    const explicit = readExplicitKey(apiKeyFile, deleteAfterRead);
    if ("error" in explicit) return explicit;
    apiKey = explicit.key;
    deleteKeyFile = explicit.remove;
  } else if (!apiKeyProvided) {
    const envKey = process.env.ATOMIC_AGENT_API_KEY;
    apiKey = envKey && envKey.length > 0 ? envKey : null;
    apiKeyFromEnvironment = apiKey !== null;
  }
  // A bearer header is trimmed before it is compared, so a key of only
  // whitespace could never be sent back: serve would start and refuse
  // every request.
  if (!reapOnly && apiKey !== null && apiKey.trim().length === 0) {
    return {
      error:
        "the API key is only whitespace (--api-key or ATOMIC_AGENT_API_KEY); set a real token",
    };
  }
  if (!reapOnly && apiKey === null && !apiKeyFromStdin && !isLoopbackListenHost(host)) {
    return { error: missingKeyOnNetworkError(host) };
  }
  // ATO-1126: on the network the key is all that stands between a stranger and the agent's tools.
  if (!reapOnly && apiKey !== null && apiKey.trim().length < MIN_EXPLICIT_KEY_LENGTH) {
    return { error: explicitKeyLengthError() };
  }
  let tunnel: TunnelRequest | null = null;
  if (tunnelName !== null || tunnelHostname !== null) {
    if (tunnelName === null || tunnelHostname === null) {
      return {
        error:
          "a named tunnel needs both --tunnel-name and --tunnel-hostname (or use --tunnel alone for a quick tunnel)",
      };
    }
    tunnel = { mode: "named", name: tunnelName, hostname: tunnelHostname };
  } else if (quickTunnel) {
    tunnel = { mode: "quick" };
  }
  return {
    host,
    port,
    workingDir: workingDir ?? process.cwd(),
    apiKey,
    apiKeyFromEnvironment,
    apiKeyFromArgument: apiKeyProvided,
    apiKeyFromStdin,
    ...(deleteKeyFile === undefined ? {} : { deleteKeyFile }),
    noApproval,
    refuseApprovals,
    parentPid,
    noParentExit,
    reapOnly,
    tunnel,
  };
}

/**
 * Whether a `--host` value only accepts connections from this machine.
 * Decided from the literal alone, never by a DNS lookup:
 *  - `localhost` (and `localhost.`);
 *  - an IPv4 literal in 127/8, as `net.isIP` accepts it (dotted quad
 *    only, so shorthand such as `127.1` or `127.0.0.256` is not one);
 *  - the IPv6 loopback in any spelling (`::1`, `0:0:0:0:0:0:0:1`) and
 *    an IPv4-mapped 127/8 address (`::ffff:127.0.0.1`).
 * Everything else, `0.0.0.0`, `::`, a LAN address, a hostname or a
 * numeric string that is not an IP literal, counts as reachable from
 * other machines.
 */
export function isLoopbackListenHost(host: string): boolean {
  const h = host.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (h === "localhost") return true;
  const kind = isIP(h);
  if (kind === 4) return h.split(".")[0] === "127";
  if (kind === 6) {
    // The URL parser prints the canonical compressed form, so every
    // spelling of one address compares equal. A zone id (`fe80::1%eth0`)
    // passes isIP but not the URL parser, and is never loopback.
    if (h.includes("%")) return false;
    const canonical = new URL(`http://[${h}]/`).hostname;
    return canonical === "[::1]" || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(canonical);
  }
  return false;
}

/**
 * Whoever holds the key gets the agent and every tool it runs: shell
 * commands, file writes, the config file. On loopback serve falls back to
 * its own generated key (`serve-api-key.ts`); on a network host the parse
 * wants a key the operator chose and knows (ATO-760), so a machine never
 * opens to the network with a key nobody meant to hand out.
 */
function missingKeyOnNetworkError(host: string): string {
  return (
    `--host ${host} accepts connections from other machines, and whoever holds the API key ` +
    "can run the agent and its tools there. " +
    "Choose the key yourself with --api-key <token> or the ATOMIC_AGENT_API_KEY environment variable " +
    "(for example: export ATOMIC_AGENT_API_KEY=$(openssl rand -hex 24)), " +
    "or listen on 127.0.0.1"
  );
}

/**
 * ATO-1126: the addresses other devices on the network use, when serve
 * listens on every interface (`0.0.0.0`, `::`): this machine's non-internal
 * IPv4 addresses. None for a loopback or a single named host.
 */
export function lanUrls(
  host: string,
  port: number,
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces(),
): string[] {
  const h = host.replace(/^\[|\]$/g, "");
  if (h !== "0.0.0.0" && h !== "::") return [];
  const out: string[] = [];
  for (const list of Object.values(interfaces)) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal) out.push(`http://${a.address}:${port}`);
    }
  }
  return out;
}

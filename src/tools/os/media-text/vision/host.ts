import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { open, readFile, stat } from "node:fs/promises";
import type { Socket } from "node:net";
import { isAbsolute } from "node:path";
import { coreSessionPath, readCoreBackend, readCoreJson, type CoreSessionRecord } from "../../../../local-llm/core/core-state.js";
import { readCoreProcessIdentityAsync, type CoreProcessIdentity } from "../../../../local-llm/core/core-process-identity.js";
import { managedListenerAllowsCredentials } from "../../../../local-llm/server/managed-listener-identity.js";
import { Refusal } from "./transport.js";
import { findPortHolder, readExecutablePath, runCommand } from "../../../../local-llm/server/port-holder.js";
import { resolveLaunchFilePath } from "../../../../local-llm/backend-paths.js";
import type { LaunchRecord } from "../../../../local-llm/server/daemon-lifecycle.js";

// An absent session is cold only if there is no evidence of another listener.
export async function listenerPresent(port: number) {
  return !!await findPortHolder(port, { requireSingleOwner: true });
}

export function readSession(dir: string) {
  return readCoreJson<CoreSessionRecord & CoreProcessIdentity>(coreSessionPath(dir, "chat"));
}

// Compare the objects, not the spelling (symlinks, case and DOS aliases).
export async function sameFile(a: string, b: string) {
  if (!isAbsolute(a) || !isAbsolute(b)) return false;
  const [x, y] = await Promise.all([stat(a, { bigint: true }), stat(b, { bigint: true })]);
  return x.isFile() && x.ino !== 0n && x.ino === y.ino && x.dev === y.dev;
}

export async function digest(path: string, birth: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const file = await open(path, "r");
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || !before.ino || Number(before.ctimeMs) > birth) throw new Refusal("identity");
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false, highWaterMark: 1024 * 1024, signal })) hash.update(chunk);
    const after = await stat(path, { bigint: true });
    if (after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size ||
        after.ctimeNs !== before.ctimeNs || after.mtimeNs !== before.mtimeNs) throw new Refusal("identity");
    return hash.digest("hex");
  } finally { await file.close(); }
}

function inspect(file: string, args: string[], signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(file, args, { signal, windowsHide: true, encoding: "utf8", maxBuffer: 1024 * 1024 },
      (err, stdout) => err ? reject(new Refusal("identity")) : resolve(stdout));
    child.stdin?.end();
  });
}

// In addition to the listening socket, bind proof to the accepted connection.
// A listener that came back after a port swap cannot vouch for the old peer.
async function commandOfPeer(pid: number, socket: Socket, signal: AbortSignal) {
  const port = socket.remotePort!;
  const client = socket.localPort!;
  const host = socket.remoteAddress === "::1" ? "[::1]" : "127.0.0.1";
  if (!Number.isSafeInteger(pid) || pid <= 0 || !client) throw new Refusal("identity");
  if (process.platform === "win32") {
    const table = await inspect("netstat.exe", ["-ano"], signal);
    const rows = table.split(/\r?\n/).map(line => line.trim().split(/\s+/))
      .filter(c => c[0] === "TCP" && c[1] === host + ":" + port && c[2] === host + ":" + client);
    if (rows.length !== 1 || Number(rows[0]![4]) !== pid) throw new Refusal("identity");
    return inspect("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      '(Get-CimInstance Win32_Process -Filter "ProcessId=' + pid + '" -ErrorAction Stop).CommandLine'], signal);
  }
  if (process.platform === "linux") {
    const table = await inspect("ss", ["-Htnp", "state", "established", "sport = :" + port, "dport = :" + client], signal);
    const owners = [...table.matchAll(/pid=(\d+)/g)];
    if (owners.length !== 1 || Number(owners[0]![1]) !== pid ||
        !table.includes(host + ":" + port) || !table.includes(host + ":" + client)) throw new Refusal("identity");
    const dir = "/proc/" + pid;
    const env = await readFile(dir + "/environ", { signal, encoding: "utf8" });
    if (/(?:^|\0)LLAMA_(?:ARG_)?(?:LOG|TRACE|VERBOSE|DEBUG|SERVER_SLOTS_DEBUG|SLOT_SAVE|PROMPT_CACHE|CACHE_DISK|PROMPTS_LOG)/i.test(env)) {
      throw new Refusal("identity", "registrazione del server attiva");
    }
    return readFile(dir + "/cmdline", { signal, encoding: "utf8" });
  }
  if (process.platform === "darwin") {
    const table = await inspect("/usr/sbin/lsof", ["-nP", "-a", "-p", String(pid), "-iTCP", "-sTCP:ESTABLISHED", "-Fn"], signal);
    if (!table.split("\n").includes("n" + host + ":" + port + "->" + host + ":" + client)) throw new Refusal("identity");
    return inspect("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="], signal);
  }
  throw new Refusal("identity");
}

export async function observeListener(dir: string, session: CoreSessionRecord & CoreProcessIdentity, socket: Socket, signal: AbortSignal) {
  const backend = readCoreBackend(dir, session.coreVersion);
  const launch = readCoreJson<LaunchRecord>(resolveLaunchFilePath(dir));
  if (!backend || !launch || launch.pid !== session.pid || launch.modelId !== session.model_id ||
      launch.loraAdapter || !session.pidStartTimeMs || !(launch.launchedAt >= session.pidStartTimeMs)) throw new Refusal("identity");
  if (launch.promptCacheFingerprint) throw new Refusal("identity", "registrazione del server attiva");
  const image = await readExecutablePath(session.pid, runCommand, process.platform, undefined);
  if (!image || !await sameFile(backend.binary, image)) throw new Refusal("identity");
  const command = await commandOfPeer(session.pid, socket, signal);
  if (!await managedListenerAllowsCredentials(dir, session.port, signal, session)) throw new Refusal("identity");
  const { pidStartTimeMs: birth, pidStartId } = await readCoreProcessIdentityAsync(session.pid);
  // Core registers via uptime, whereas /proc/stat btime has second resolution.
  // Only an exact Linux boot UUID + kernel start tick can bridge that rounding.
  const ticks = process.platform === "linux" && !!session.pidStartId;
  if (!birth || !Number.isFinite(birth) || birth <= 0 ||
      (ticks ? pidStartId !== session.pidStartId || Math.abs(birth - session.pidStartTimeMs) >= 1000
             : birth !== session.pidStartTimeMs)) throw new Refusal("identity");
  return { pid: session.pid, birth, pidStartId, command,
    gpu: /cuda|metal|vulkan|rocm|hipblas|sycl/i.test(backend.backend) };
}

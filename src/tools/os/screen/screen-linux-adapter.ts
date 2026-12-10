/** #1680 sw2: explicit host-only, read-only Linux accessibility snapshots. */
import { lstat, readFile, readlink } from "node:fs/promises";
import { posix } from "node:path";
import { requireApproval, type DangerousToolOptions } from "../../../approval/dangerous-tool.js";
import { maskSecrets, knownSecretsFromEnv } from "../../../error-reporting/secret-detector.js";
import type { ToolContext } from "../../tool-registry.js";
import { parseScreenElementSnapshot, type ScreenSnapshotOwner } from "./screen-element-contract.js";
import { captureLinuxAtspi } from "./screen-linux-atspi.js";
export interface LinuxScreenTarget extends ScreenSnapshotOwner { pid: number; window: number }
export interface LinuxScreenDependencies {
  enabled?: boolean;
  approval: DangerousToolOptions;
  /** Current host-selected window generation, never a tool argument or saved grant. */
  target: (ctx: ToolContext) => LinuxScreenTarget;
  /** Host-only fixture seams. Production uses the native platform and helpers. */
  platform?: () => string;
  identity?: (target: LinuxScreenTarget) => Promise<string>;
  capture?: (target: LinuxScreenTarget, signal: AbortSignal) => Promise<string>;
}
const protectedExecutables = new Set(["keepassxc", "keepass", "seahorse", "gcr-prompter", "gnome-keyring-daemon", "kwalletmanager", "kwalletmanager5", "1password", "bitwarden"]);
export const linuxScreenExecutableAllowed = (path: string) => !protectedExecutables.has(posix.basename(path).toLowerCase());
async function nativeIdentity(target: LinuxScreenTarget): Promise<string> {
  const directory = `/proc/${target.pid}`;
  const [info, raw, executable] = await Promise.all([lstat(directory, { bigint: true }), readFile(directory + "/stat", "utf8"), readlink(directory + "/exe")]);
  const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
  if (info.uid !== BigInt(process.getuid!()) || fields.length < 20 || /^[ZX]$/.test(fields[0]!) || !/^\d+$/.test(fields[19]!) || !linuxScreenExecutableAllowed(executable.replace(/ \(deleted\)$/, ""))) throw Error("Screen target unavailable or protected.");
  return `${info.dev}:${info.ino}:${fields[19]}:${executable}`;
}
const refused = () => Error("Linux accessibility snapshot refused; target, process or bounded data changed.");
function admitted(target: LinuxScreenTarget, ctx: ToolContext): LinuxScreenTarget {
  if (!target || Object.keys(target).sort().join() !== "appId,generation,pid,sessionId,window" || target.sessionId !== ctx.sessionId ||
      ![target.sessionId, target.appId, target.generation].every(v => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\x00-\x1f\x7f]/.test(v)) ||
      !Number.isSafeInteger(target.pid) || target.pid < 1 || !Number.isSafeInteger(target.window) || target.window < 0 || target.window > 1023) throw refused();
  return Object.freeze({ sessionId: target.sessionId, appId: target.appId, generation: target.generation, pid: target.pid, window: target.window });
}
export function createLinuxScreenAdapter(deps: LinuxScreenDependencies) {
  if (typeof deps.target !== "function" || deps.approval?.approvalRequired !== true || !deps.approval.approvals) throw refused();
  return { async snapshot(ctx: ToolContext) {
    if (deps.enabled !== true) throw Error("Linux accessibility backend is disabled.");
    if ((deps.platform?.() ?? process.platform) !== "linux") throw Error("Accessibility element backend is supported only on Linux.");
    ctx.signal.throwIfAborted(); const target = admitted(deps.target(ctx), ctx);
    const identity = deps.identity ?? nativeIdentity, capture = deps.capture ?? captureLinuxAtspi;
    const before = await identity(target); ctx.signal.throwIfAborted();
    const verify = async () => {
      ctx.signal.throwIfAborted();
      if (JSON.stringify(admitted(deps.target(ctx), ctx)) !== JSON.stringify(target) || await identity(target) !== before) throw refused();
      ctx.signal.throwIfAborted();
    };
    await requireApproval(deps.approval, { sessionId: ctx.sessionId, tool: "screen.elements", category: "screen_capture", askEveryLevel: true,
      reason: "Read only this selected Linux accessibility window; no input or screenshot storage", workdir: ctx.workingDir,
      preview: `${maskSecrets(target.appId, knownSecretsFromEnv())}; PID ${target.pid}; window ${target.window}` }, ctx.signal, true);
    await verify();
    let raw: string; try { raw = await capture(target, ctx.signal); } catch (error) { ctx.signal.throwIfAborted(); if ((error as NodeJS.ErrnoException)?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw Error("Linux accessibility snapshot too large (64 KiB limit)."); throw Error("Linux accessibility unavailable: AT-SPI/GI and a session accessibility bus are required."); }
    await verify();
    if (typeof raw !== "string" || raw.length > 65536 || Buffer.byteLength(raw) > 65536) throw Error("Linux accessibility snapshot too large (64 KiB limit).");
    let value: Record<string, unknown>; try { value = JSON.parse(raw) as Record<string, unknown>; } catch { throw refused(); }
    if (!value || Object.keys(value).sort().join() !== "snapshot,truncated" || typeof value.truncated !== "boolean") throw refused();
    const snapshot = parseScreenElementSnapshot(JSON.stringify(value.snapshot), { sessionId: target.sessionId, appId: target.appId, generation: target.generation }); if (!snapshot) throw refused();
    return Object.freeze({ snapshot, truncated: value.truncated, untrusted: true as const });
  } };
}

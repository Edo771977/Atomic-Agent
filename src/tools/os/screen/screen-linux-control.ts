/** Host-only #1691 first action. Separate opt-in from read access; no model tool. */
import { lstat, readFile, readlink } from "node:fs/promises";
import { posix } from "node:path";
import { requireApproval, type DangerousToolOptions } from "../../../approval/dangerous-tool.js";
import { currentApprovalPresentation, withApprovalPresentation } from "../../../approval/approval-presentation.js";
import { knownSecretsFromEnv, maskSecrets } from "../../../error-reporting/secret-detector.js";
import type { ToolContext } from "../../tool-registry.js";
import { linuxScreenExecutableAllowed, type LinuxScreenTarget } from "./screen-linux-adapter.js";
import { inspectLinuxControl, invokeLinuxControl, type LinuxControlObservation } from "./screen-linux-control-atspi.js";
export interface LinuxControlSelector { readonly path: readonly number[]; readonly role: string; readonly name: string }
export interface LinuxScreenControlDependencies {
  enabled?: boolean;
  platform?: () => string;
  approval: DangerousToolOptions & { approvals: NonNullable<DangerousToolOptions["approvals"]> };
  target: (ctx: ToolContext) => LinuxScreenTarget;
  identity?: (target: LinuxScreenTarget) => Promise<string>;
  inspect?: (target: LinuxScreenTarget, path: readonly number[], signal: AbortSignal) => Promise<LinuxControlObservation>;
  invoke?: (target: LinuxScreenTarget, path: readonly number[], expected: LinuxControlObservation, signal: AbortSignal) => Promise<boolean>;
}
const refused = () => Error("Chosen window or button unavailable, sensitive or changed; ask the human for a fresh ordinary selection and approval.");
const sensitive = /\b(?:password|passphrase|secret|token|(?:api|access|private)[ _-]?key|one.?time|card.?number|cvc|cvv|pin)\b/i;
const text = (value: unknown, limit: number): value is string => typeof value === "string" && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
async function identity(target: LinuxScreenTarget): Promise<string> {
  const directory = `/proc/${target.pid}`;
  const [info, raw, executable] = await Promise.all([lstat(directory, { bigint: true }), readFile(directory + "/stat", "utf8"), readlink(directory + "/exe")]);
  const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/), name = posix.basename(executable).toLowerCase();
  if (info.uid !== BigInt(process.getuid!()) || fields.length < 20 || /^[ZX]$/.test(fields[0]!) || !/^\d+$/.test(fields[19]!) || !linuxScreenExecutableAllowed(executable) || /^(?:chromium|chrome|firefox|brave|.*terminal|konsole|xterm|gnome-shell)$/.test(name)) throw refused();
  return `${info.dev}:${info.ino}:${fields[19]}:${executable}`;
}
function admitted(target: LinuxScreenTarget, ctx: ToolContext): LinuxScreenTarget {
  if (!target || Object.keys(target).sort().join() !== "appId,generation,pid,sessionId,window" || target.sessionId !== ctx.sessionId || ![target.sessionId, target.appId, target.generation].every(value => text(value, 200)) || !Number.isSafeInteger(target.pid) || target.pid < 1 || !Number.isSafeInteger(target.window) || target.window < 0 || target.window > 1023) throw refused();
  return Object.freeze({ sessionId: target.sessionId, appId: target.appId, generation: target.generation, pid: target.pid, window: target.window });
}
function observed(row: LinuxControlObservation): LinuxControlObservation {
  if (!row || Object.keys(row).sort().join() !== "elementKey,enabled,name,nameHash,processKey,role,sensitive,windowKey" || !text(row.windowKey, 512) || !text(row.elementKey, 512) || row.role !== "push button" || row.sensitive !== false || row.enabled !== true || !text(row.name, 120) || sensitive.test(row.name) || !/^[a-f0-9]{64}$/.test(row.nameHash) || !/^[a-f0-9]{64}$/.test(row.processKey)) throw refused();
  return Object.freeze({ processKey: row.processKey, windowKey: row.windowKey, elementKey: row.elementKey, role: row.role, name: row.name, nameHash: row.nameHash, sensitive: row.sensitive, enabled: row.enabled });
}
export function createLinuxScreenControl(deps: LinuxScreenControlDependencies) {
  if (typeof deps.target !== "function" || deps.approval?.approvalRequired !== true || !deps.approval.approvals) throw refused();
  let busy = false;
  return { async click(selection: LinuxControlSelector, ctx: ToolContext) {
    if (deps.enabled !== true) throw Error("Linux screen control is disabled; ask the human to enable the separate host option.");
    if ((deps.platform?.() ?? process.platform) !== "linux") throw Error("This screen control backend requires Linux; ask the human to act manually.");
    if (busy) throw refused();
    if (!selection || Object.keys(selection).sort().join() !== "name,path,role" || selection.role !== "push button" || !text(selection.name, 120) || !Array.isArray(selection.path) || selection.path.length > 14 || !selection.path.every(i => Number.isSafeInteger(i) && i >= 0 && i < 200)) throw refused();
    const element = Object.freeze({ path: Object.freeze([...selection.path]), role: selection.role, name: selection.name });
    const secrets = knownSecretsFromEnv();
    const mask = (value: string) => maskSecrets(value, secrets);
    // The host supplies the already masked semantic selector; it never becomes a native ID.
    if (mask(element.name) !== element.name) throw refused();
    busy = true;
    try {
      ctx.signal.throwIfAborted(); const target = admitted(deps.target(ctx), ctx);
      const readIdentity = deps.identity ?? identity, inspect = deps.inspect ?? inspectLinuxControl, invoke = deps.invoke ?? invokeLinuxControl;
      const before = await readIdentity(target); if (!text(before, 4096)) throw refused(); ctx.signal.throwIfAborted();
      const initial = observed(await inspect(target, element.path, ctx.signal));
      if (initial.role !== element.role || mask(initial.name) !== element.name) throw refused(); ctx.signal.throwIfAborted();
      const parent = currentApprovalPresentation(), parentMask = parent?.captureMask();
      await withApprovalPresentation({ captureMask: () => value => mask(parentMask?.(value) ?? value), beginWait: parent?.beginWait ?? (() => () => {}) }, () => requireApproval(deps.approval, {
        sessionId: ctx.sessionId, tool: "screen.click", category: "screen_control", askEveryLevel: true,
        reason: "Invoke this ordinary button once; cancellation or uncertain completion must not be retried automatically", preview: JSON.stringify({ action: "click", app: mask(target.appId), element }), workdir: ctx.workingDir,
      }, ctx.signal, true));
      ctx.signal.throwIfAborted();
      if (JSON.stringify(admitted(deps.target(ctx), ctx)) !== JSON.stringify(target) || await readIdentity(target) !== before) throw refused();
      const current = observed(await inspect(target, element.path, ctx.signal));
      if (JSON.stringify(current) !== JSON.stringify(initial)) throw refused();
      ctx.signal.throwIfAborted();
      let completed = false;
      try {
        completed = await invoke(target, element.path, current, ctx.signal);
        if (ctx.signal.aborted || await readIdentity(target) !== before || JSON.stringify(admitted(deps.target(ctx), ctx)) !== JSON.stringify(target)) completed = false;
      } catch { /* OS completion is uncertain; never retry the action. */ }
      return Object.freeze({ kind: "click" as const, element, completion: completed ? "completed" as const : "uncertain" as const, untrusted: true as const });
    } finally { busy = false; }
  } };
}

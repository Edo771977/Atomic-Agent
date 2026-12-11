/** #1680 first Windows slice: host-only UIA reads, never input or screenshots. */
import { requireApproval, type DangerousToolOptions } from "../../../approval/dangerous-tool.js";
import { maskSecrets, knownSecretsFromEnv } from "../../../error-reporting/secret-detector.js";
import type { ToolContext } from "../../tool-registry.js";
import { parseScreenElementSnapshot, type ScreenSnapshotOwner } from "./screen-element-contract.js";
import { captureWindowsUia, windowsScreenIdentity } from "./screen-windows-uia.js";
export interface WindowsScreenTarget extends ScreenSnapshotOwner { pid: number; window: number }
export interface WindowsScreenDependencies {
  enabled?: boolean;
  approval: DangerousToolOptions;
  target: (ctx: ToolContext) => WindowsScreenTarget;
  /** Host-only fixture seams. No model or persisted scenario authority. */
  platform?: () => string;
  identity?: (target: WindowsScreenTarget, signal: AbortSignal) => Promise<string>;
  capture?: (target: WindowsScreenTarget, signal: AbortSignal) => Promise<string>;
}
const refused = () => Error("Windows UIA snapshot refused; target, process or bounded data changed. Ask the human to select the window and retry.");
function admitted(target: WindowsScreenTarget, ctx: ToolContext): WindowsScreenTarget {
  if (!target || Object.keys(target).sort().join() !== "appId,generation,pid,sessionId,window" || target.sessionId !== ctx.sessionId ||
      ![target.sessionId, target.appId, target.generation].every(v => typeof v === "string" && v.length > 0 && v.length <= 200 && maskSecrets(v, knownSecretsFromEnv()) === v && !/[\x00-\x1f\x7f]/.test(v)) ||
      !Number.isSafeInteger(target.pid) || target.pid < 1 || !Number.isSafeInteger(target.window) || target.window < 1 || target.window > 0xffffffff) throw refused();
  return Object.freeze({ sessionId: target.sessionId, appId: target.appId, generation: target.generation, pid: target.pid, window: target.window });
}
export function createWindowsScreenAdapter(deps: WindowsScreenDependencies) {
  if (typeof deps.target !== "function" || deps.approval?.approvalRequired !== true || !deps.approval.approvals) throw refused();
  return { async snapshot(ctx: ToolContext) {
    if (deps.enabled !== true) throw Error("Windows UIA backend is disabled.");
    if ((deps.platform?.() ?? process.platform) !== "win32") throw Error("UIA accessibility backend is supported only on Windows; ask the human for a supported host.");
    ctx.signal.throwIfAborted(); const target = admitted(deps.target(ctx), ctx);
    const identity = deps.identity ?? windowsScreenIdentity, capture = deps.capture ?? captureWindowsUia;
    const before = await identity(target, ctx.signal); ctx.signal.throwIfAborted();
    if (typeof before !== "string" || !before || before.length > 4096) throw refused();
    const verify = async () => { ctx.signal.throwIfAborted(); if (JSON.stringify(admitted(deps.target(ctx), ctx)) !== JSON.stringify(target) || await identity(target, ctx.signal) !== before) throw refused(); ctx.signal.throwIfAborted(); };
    await requireApproval(deps.approval, { sessionId: ctx.sessionId, tool: "screen.elements", category: "screen_capture", askEveryLevel: true,
      reason: "Read only this host-selected Windows UIA window; no input or screenshot storage", workdir: ctx.workingDir,
      preview: `${maskSecrets(target.appId, knownSecretsFromEnv())}; PID ${target.pid}; window ${target.window}` }, ctx.signal, true);
    await verify(); const raw = await capture(target, ctx.signal); await verify();
    if (typeof raw !== "string" || raw.length > 65536 || Buffer.byteLength(raw) > 65536) throw refused();
    let value: Record<string, unknown>; try { value = JSON.parse(raw) as Record<string, unknown>; } catch { throw refused(); }
    if (!value || Object.keys(value).sort().join() !== "snapshot,truncated" || typeof value.truncated !== "boolean") throw refused();
    const snapshot = parseScreenElementSnapshot(JSON.stringify(value.snapshot), { sessionId: target.sessionId, appId: target.appId, generation: target.generation }); if (!snapshot) throw refused();
    return Object.freeze({ snapshot, truncated: value.truncated, untrusted: true as const });
  } };
}

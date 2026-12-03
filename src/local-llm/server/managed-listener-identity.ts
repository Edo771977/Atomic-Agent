import { readFileSync, realpathSync } from "node:fs";
import { resolveEmbeddingPidFilePath, resolvePidFilePath } from "../backend-paths.js";
import { coreSessionPath, readCoreJson, type CoreSessionRecord } from "../core/core-state.js";
import { findRegisteredEnginePortHolder, judgeEnginePid, ownedEngineChild, readEngineIdentity, readRecordedEnginePid } from "./engine-pid-identity.js";
import type { ManagedSamplingBinding } from "../catalog/gguf-sampling.js";
import { withinStopDeadline, remainingStopMs } from "./engine-stop-budget.js";

function samePath(a: string, b: string): boolean {
  const canonical = (path: string) => {
    try { path = realpathSync.native(path); } catch { /* missing evidence is checked separately */ }
    return process.platform === "win32" ? path.replaceAll("\\", "/").toLowerCase() : path;
  };
  return canonical(a) === canonical(b);
}

/** Internal credential gate, never authority from a filename or live PID alone. */
export async function managedListenerAllowsCredentials(
  dataDir: string,
  port: number,
  signal?: AbortSignal,
  expectedCore?: CoreSessionRecord,
  onVerifiedCoreChat?: (binding: ManagedSamplingBinding) => void,
): Promise<boolean> {
  signal?.throwIfAborted();
  const deadline = Date.now() + 3000;
  const proof = withinStopDeadline(async () => {
    const holder = await findRegisteredEnginePortHolder(port, deadline, true);
    if (!holder?.atagDataDir || !samePath(holder.atagDataDir, dataDir)) return false;
    for (const role of ["chat", "embedding"] as const) {
      const pidPath = role === "chat" ? resolvePidFilePath(dataDir) : resolveEmbeddingPidFilePath(dataDir);
      const path = holder.coreManaged ? coreSessionPath(dataDir, role) : pidPath;
      const record = holder.coreManaged ? readCoreJson<CoreSessionRecord>(path) : readRecordedEnginePid(path);
      if (!record || record.pid !== holder.pid) continue;
      if (holder.coreManaged) {
        const core = record as CoreSessionRecord;
        if (core.awaitingExit || core.port !== port || (expectedCore && JSON.stringify(core) !== JSON.stringify(expectedCore))) continue;
      } else {
        if (expectedCore) continue;
        try { if (Number(readFileSync(path, "utf8").trim()) !== holder.pid) continue; } catch { continue; }
      }
      const serialized = JSON.stringify(record);
      const child = !holder.coreManaged ? ownedEngineChild(pidPath, holder.pid) : undefined;
      if (!child) {
        const current = await readEngineIdentity(holder.pid, process.platform, remainingStopMs(deadline, 3000));
        if (!(await judgeEnginePid(holder.pid, { record, readIdentity: async () => current, deadlineMs: deadline })).signal) continue;
      }
      const latest = await findRegisteredEnginePortHolder(port, deadline, true);
      if (latest?.pid !== holder.pid || latest.coreManaged !== holder.coreManaged || !latest.atagDataDir || !samePath(latest.atagDataDir, dataDir)) return false;
      const fresh = holder.coreManaged ? readCoreJson<CoreSessionRecord>(path) : readRecordedEnginePid(path);
      if (JSON.stringify(fresh) !== serialized) return false;
      if (!holder.coreManaged) {
        try { if (Number(readFileSync(path, "utf8").trim()) !== holder.pid) return false; } catch { return false; }
      }
      if (child && ownedEngineChild(pidPath, holder.pid) !== child) return false;
      signal?.throwIfAborted();
      if (onVerifiedCoreChat && holder.coreManaged && role === "chat") {
        const core = fresh as CoreSessionRecord;
        if (core.is_embedding === false && typeof core.model_id === "string" && typeof core.model_path === "string") {
          onVerifiedCoreChat({ modelId: core.model_id, modelPath: core.model_path, loadIdentity: core.samplingLoadIdentity });
        }
      }
      return true;
    }
    return false;
  }, deadline, false).catch(() => false);
  // A probe/controller deadline includes OS work, even if an OS helper is slow.
  if (!signal) return proof;
  return new Promise<boolean>((resolve, reject) => {
    const aborted = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
    proof.then(resolve, reject).finally(() => signal.removeEventListener("abort", aborted));
  });
}

import { randomBytes } from "node:crypto";
import { addHttpToken, removeHttpToken } from "../http/http-token-store.js";
import { readCoreProcessIdentitySync } from "../local-llm/core/core-process-identity.js";

export type LaunchTokenResult = { ok: true; token: string; release: () => void } | { ok: false; error: string };

/** Same protected registry as named tokens; unknown process identity fails closed. */
export function issueLaunchToken(stateDir: string, serverPid: number): LaunchTokenResult {
  const identity = readCoreProcessIdentitySync(process.pid);
  if (identity.pidStartTimeMs === undefined) return { ok: false, error: "cannot verify the launch process identity" };
  const name = `launch-${process.pid}-${randomBytes(8).toString("hex")}`;
  const result = addHttpToken(stateDir, name, "member", () => new Date(), {
    pid: process.pid, pidStartTimeMs: identity.pidStartTimeMs, serverPid,
    ...(identity.pidStartId ? { pidStartId: identity.pidStartId } : {}),
  });
  if (!result.ok) return result;
  let released = false;
  const release = (): void => {
    if (released) return;
    // Concurrent registry writers fail closed. Bounded retries cover the short
    // atomic edit; the process binding invalidates any leftover digest on exit.
    for (let n = 0; n < 20; n++) {
      const removed = removeHttpToken(stateDir, name);
      if (removed.ok) { released = true; return; }
      if (!removed.error.includes("locked")) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
    throw new Error("cannot revoke the launch token; stop launch to invalidate it");
  };
  // Synchronous exit cannot throw or print a credential. Liveness still fails
  // closed after SIGKILL, where no JavaScript cleanup can execute.
  const onExit = (): void => { try { release(); } catch { /* digest is process-bound */ } };
  process.once("exit", onExit);
  return { ok: true, token: result.token, release: () => { try { release(); } finally { process.off("exit", onExit); } } };
}

import { mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureToolRunnerDir, ownerOnlyPath } from "./tool-runner-registry.js";
import type { ToolRunnerPayload } from "./tool-runner.js";

/** Dedicated owner-only bootstrap channel, independent of OS argv/env limits. */
export function writeToolRunnerPayload(payload: ToolRunnerPayload): { path: string; cleanup(): void } {
  const parent = join(payload.stateDir, "tool-bootstrap");
  ensureToolRunnerDir(parent);
  const directory = join(parent, payload.executionId);
  mkdirSync(directory, { mode: 0o700 });
  const path = join(directory, "payload.json");
  const cleanup = () => {
    try { unlinkSync(path); } catch { /* already consumed or launch failed */ }
    try { rmdirSync(directory); } catch { /* already consumed */ }
  };
  try {
    // Windows inherits only the current owner's ACE from the secured parent.
    writeFileSync(path, JSON.stringify({ ...payload, env: Object.entries(payload.env) }), { flag: "wx", mode: 0o600 });
    if (!ownerOnlyPath(path, false)) throw new Error("Tool bootstrap channel must be owner-only");
    return { path, cleanup };
  } catch (error) { cleanup(); throw error; }
}
export function readToolRunnerPayload(path: string): ToolRunnerPayload {
  try {
    const payload = JSON.parse(readFileSync(path, "utf8"));
    payload.env = Object.fromEntries(payload.env);
    return payload as ToolRunnerPayload;
  } finally { unlinkSync(path); }
}

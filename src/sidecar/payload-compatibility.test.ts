import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetConfigCache } from "../config/index.js";
import { bootstrapSidecar } from "./main.js";
import type { SidecarResponse } from "./sidecar-events.js";

let stateDir: string;
let wire: string;
let sidecar: Awaited<ReturnType<typeof bootstrapSidecar>>;
let kept: Array<readonly [NodeJS.EventEmitter, string, ReturnType<NodeJS.EventEmitter["listeners"]>]>;
beforeEach(async () => {
  stateDir = mkdtempSync(join(tmpdir(), "sidecar-payload-"));
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", stateDir);
  resetConfigCache();
  wire = "";
  vi.spyOn(process.stdout, "write").mockImplementation(chunk => { wire += String(chunk); return true; });
  const streams: Array<[NodeJS.EventEmitter, string]> = [[process.stdin, "data"], [process.stdin, "end"], [process.stdout, "error"], [process.stdout, "close"]];
  kept = streams.map(([emitter, event]) => [emitter, event, emitter.listeners(event).slice()] as const);
  sidecar = await bootstrapSidecar();
});
afterEach(async () => {
  await sidecar?.shutdown();
  for (const [emitter, event, listeners] of kept ?? []) {
    for (const listener of emitter.listeners(event)) if (!listeners.includes(listener)) emitter.removeListener(event, listener as () => void);
  }
  vi.restoreAllMocks(); vi.unstubAllEnvs(); resetConfigCache();
  rmSync(stateDir, { recursive: true, force: true });
});
let sequence = 0;
async function ask(type: string, payload: unknown): Promise<Pick<SidecarResponse, "ok" | "payload" | "error">> {
  const id = `payload-${++sequence}`;
  process.stdin.emit("data", JSON.stringify({ kind: "request", id, type, payload }) + "\n");
  await vi.waitFor(() => expect(wire).toContain(`"correlationId":"${id}"`));
  const response = wire.trim().split("\n").map(line => JSON.parse(line) as SidecarResponse).find(frame => frame.correlationId === id)!;
  return { ok: response.ok, payload: response.payload, error: response.error };
}
const forms = [undefined, null, {}];
it.each(["ping", "shutdown", "cancel", "skill_list", "list_projects"].flatMap(type => forms.map(payload => [type, payload] as const)))(
  "%s accepts optional payload %j as its empty-object baseline", async (type, payload) => {
    const reference = await ask(type, {});
    expect(reference.ok).toBe(true);
    expect(await ask(type, payload)).toEqual(reference);
  },
);
it("keeps ping's permissive array payload", async () => {
  expect(await ask("ping", [])).toEqual(await ask("ping", {}));
});
it.each(["start_session", "send_message", "get_compaction", "forget_project"])("%s still refuses wrong-shaped object parameters", async type => {
  for (const payload of [[], "private-ndjson-input", 7, false]) {
    expect(await ask(type, payload)).toMatchObject({ ok: false, error: { code: "invalid_params", message: "Invalid request parameters." } });
  }
  expect(wire).not.toContain("private-ndjson-input");
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { readToolRunnerPayload, writeToolRunnerPayload } from "./tool-runner-payload.js";

it("never reads or deletes an unrelated innocent file used as a channel path", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-bootstrap-foreign-"));
  try {
    const path = join(root, "innocent.txt"); writeFileSync(path, "inert fixture");
    await expect(Promise.resolve().then(() => readToolRunnerPayload(path, "inert"))).rejects.toBeDefined();
    expect(readFileSync(path, "utf8")).toBe("inert fixture");
  } finally { rmSync(root, { force: true, recursive: true }); }
});

it("keeps bootstrap data available during a live slow startup, then closes on cleanup", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const root = mkdtempSync(join(tmpdir(), "atag-bootstrap-lifetime-"));
  const payload = { cwd: root, stateDir: root, discoveryDir: join(root, "discovery"), executionId: "a".repeat(32), command: process.execPath, args: ["inert fixture"], env: { INERT_FIXTURE: "value" } };
  const transport = writeToolRunnerPayload(payload);
  try {
    await new Promise(resolve => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(31_000);
    if (process.platform === "win32") {
      await expect(readToolRunnerPayload(transport.path, transport.token, "owner")).resolves.toMatchObject(payload);
      await expect(readToolRunnerPayload(transport.path, transport.token, "owner")).rejects.toBeDefined();
      await vi.advanceTimersByTimeAsync(31_000);
    }
    await expect(readToolRunnerPayload(transport.path, transport.token)).resolves.toMatchObject(payload);
    transport.cleanup();
    await new Promise(resolve => setImmediate(resolve));
    await expect(readToolRunnerPayload(transport.path, transport.token)).rejects.toBeDefined();
  } finally { transport.cleanup(); vi.useRealTimers(); rmSync(root, { force: true, recursive: true }); }
});

it("closes a cancelled bootstrap even before its listener becomes ready", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-bootstrap-cancel-"));
  const transport = writeToolRunnerPayload({ cwd: root, stateDir: root, discoveryDir: root, executionId: "b".repeat(32), command: process.execPath, args: [], env: {} });
  try {
    transport.cleanup();
    await new Promise(resolve => setImmediate(resolve));
    await expect(readToolRunnerPayload(transport.path, transport.token)).rejects.toBeDefined();
  } finally { transport.cleanup(); rmSync(root, { force: true, recursive: true }); }
});

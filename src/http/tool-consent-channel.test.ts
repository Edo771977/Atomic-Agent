import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate } from "../approval/approval-gate.js";
import { createToolExecution } from "../approval/tool-execution-context.js";
import { requestToolConsent, startToolConsentChannel } from "./tool-consent-channel.js";
import type { ToolRunnerRecord } from "../sandbox/tool-runner-registry.js";

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).reverse().forEach(close => close()));
async function fixture(preapproved = false, approve = true) {
  const root = mkdtempSync(join(tmpdir(), "atag-consent-")); cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  let prompts = 0;
  const gate = new ApprovalGate({ emit: request => { prompts++; gate.resolve({ approvalId: request.approvalId, approved: approve }); }, level: 5 });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "os.shell.run", workdir: root, signal: new AbortController().signal });
  context.explicitCredits = preapproved ? 1 : 0;
  const executionId = "a".repeat(32);
  const channel = startToolConsentChannel({ executionId, context, stateDir: root, verifyCaller: () => true });
  cleanups.push(() => channel.close()); await channel.ready;
  const record: ToolRunnerRecord = { version: 1, executionId, pid: process.pid, startTime: "fixture", stateDir: root, endpoint: channel.endpoint };
  return { root, context, record, prompts: () => prompts };
}
it("asks through the real ApprovalGate even at level 5 and consumes one consent", async () => {
  const f = await fixture();
  expect(await requestToolConsent(f.record, ["import", "--help"], { startTime: "fixture" })).toBe(true);
  expect(f.prompts()).toBe(1);
  expect(await requestToolConsent(f.record, ["import", "--help"], { startTime: "fixture" })).toBe(false);
});
it("does not ask again after this execution's textual one-shot approval", async () => {
  const f = await fixture(true);
  expect(await requestToolConsent(f.record, ["import", "--help"], { startTime: "fixture" })).toBe(true);
  expect(f.prompts()).toBe(0);
  expect(await requestToolConsent(f.record, ["config", "set", "inert.fixture", "1"], { startTime: "distinct-caller-fixture" })).toBe(true);
  expect(f.prompts()).toBe(1);
});
it("never accepts a different execution id or a declined decision", async () => {
  const f = await fixture(false, false);
  expect(await requestToolConsent({ ...f.record, executionId: "b".repeat(32) }, ["import", "--help"], { startTime: "fixture" })).toBe(false);
  expect(f.prompts()).toBe(0);
  expect(await requestToolConsent(f.record, ["config", "set", "log.level", "info"], { startTime: "fixture" })).toBe(false);
  expect(f.prompts()).toBe(1);
});
it("refuses an unreachable channel, including a headless runner", async () => {
  const f = await fixture();
  expect(await requestToolConsent({ ...f.record, endpoint: f.record.endpoint + "-absent" }, ["import", "--help"], { startTime: "fixture", timeoutMs: 100 })).toBe(false);
});

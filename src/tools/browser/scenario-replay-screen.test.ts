import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { approvalRequestPayload } from "../../sidecar/approval-payload.js";
import type { ToolContext } from "../tool-registry.js";
import type { LinuxScreenDependencies } from "../os/screen/screen-linux-adapter.js";
import type { PlaywrightBackend } from "./playwright-backend.js";
import { createScenarioStore } from "./scenario-store.js";
import { parseScenarioContract } from "./scenario-contract.js";
import { createScenarioReplay, type ScenarioReplayDependencies } from "./scenario-replay.js";

const sentinel = "InertAgentCredential9m";
let root: string, ctx: ToolContext, deps: ScenarioReplayDependencies, screen: LinuxScreenDependencies;
let gate: ApprovalGate, requests: ApprovalRequest[], payloads: unknown[], trace: unknown[], deny: boolean;
let duringConsent: () => Promise<void>, duringCapture: () => Promise<void>;
const target = { sessionId: "fixture", appId: "fixture.editor", generation: "window:1", pid: 12345, window: 0 };
const scenario = (steps: unknown[] = [{ kind: "screen" }]) => ({ version: 1, name: "ordinary", createdAt: "2026-12-10T10:00:00.000Z", params: [], steps });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "screen replay città ")); requests = []; payloads = []; trace = []; deny = false;
  duringConsent = async () => {}; duringCapture = async () => {};
  ctx = { sessionId: "fixture", workingDir: root, stepIndex: 0, signal: new AbortController().signal };
  gate = new ApprovalGate({ level: 5, emit: request => {
    requests.push(request); payloads.push(approvalRequestPayload(request, gate));
    void (async () => { if (request.category === "screen_capture") await duringConsent(); gate.resolve({ approvalId: request.approvalId, approved: !(deny && request.category === "screen_capture"), grant: "category" }); })();
  } });
  const dangerous = { approvals: gate, approvalRequired: true };
  const store = createScenarioStore({ stateDir: () => root, memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null, approval: dangerous });
  const backend = { scenarioReplayAllowed: () => true, createScenarioReplaySession: vi.fn(async () => { throw Error("No browser for screen-only replay"); }) } as unknown as PlaywrightBackend;
  deps = { store, backend, dangerous, policy: { blockedDomains: [], allowedDomains: [] }, checkRead: async () => null,
    dispatchGuard: (name, args) => { trace.push([name, args]); return null; }, onDispatch: (name, args) => { trace.push([name, args]); }, onUntrustedOutput: value => { trace.push(value); }, requestParameter: async () => null };
  const recorded = JSON.parse(readFileSync(new URL("../os/screen/fixtures/linux-atspi-recording.json", import.meta.url), "utf8"));
  screen = { enabled: true, approval: dangerous, platform: () => "linux", target: vi.fn(() => target), identity: vi.fn(async () => "fixed-process-start"),
    capture: vi.fn(async () => { await duringCapture(); return JSON.stringify(recorded.payload); }) };
  Object.assign(deps, { screenLinux: screen }); vi.stubEnv("OPENAI_API_KEY", sentinel);
});
afterEach(async () => { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
async function trusted(steps?: unknown[]) { await deps.store.save(JSON.stringify(scenario(steps)), ctx); await deps.store.trust("ordinary", ctx); requests.length = 0; payloads.length = 0; }
const run = () => createScenarioReplay(deps).run("ordinary", ctx);

it("accepts only a closed inert screen step, never saved PID, input, image or approval authority", () => {
  expect(parseScenarioContract(JSON.stringify(scenario()))?.steps).toEqual([{ kind: "screen" }]);
  for (const extra of [{ pid: 1 }, { target }, { action: "click" }, { screenshot: true }, { approved: true }, { url: "about:blank" }]) {
    expect(parseScenarioContract(JSON.stringify(scenario([{ kind: "screen", ...extra }])))).toBeNull();
  }
});
it.each([undefined, false])("keeps disabled=%s inert before desktop or browser access and permits enabled normal use", async enabled => {
  await trusted(); screen.enabled = enabled;
  await expect(run()).rejects.toThrow(/screen.*disabled|disabled.*screen/i);
  expect(screen.target).not.toHaveBeenCalled(); expect(screen.identity).not.toHaveBeenCalled(); expect(screen.capture).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
  screen.enabled = true; expect((await run()).completed).toBe(1);
});
it.each([1, 2, 3, 4, 5])("asks human one-shot screen_capture for every step at level %s, ignoring session grant", async level => {
  gate.setLevel(level); await trusted([{ kind: "screen" }, { kind: "screen" }]);
  const result = await run(); expect(result.completed).toBe(2); expect(result.text).toContain("Ordinary city");
  expect(requests).toHaveLength(2); for (const request of requests) expect(request).toMatchObject({ category: "screen_capture", oneShot: true, askEveryLevel: true });
  expect(screen.capture).toHaveBeenCalledTimes(2); expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
});
it("keeps a human Deny binding with smart low, then allows a fresh human decision next turn", async () => {
  await trusted(); const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert" })); gate.setRiskReviewer({ enabled: () => true, review });
  deny = true; await expect(run()).rejects.toThrow(); deny = false; await expect(run()).rejects.toThrow();
  expect(requests).toHaveLength(1); expect(screen.capture).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled();
  gate.clearSessionGrants(ctx.sessionId); await deps.store.trust("ordinary", ctx); expect((await run()).completed).toBe(1);
});
it("rechecks changed scenario trust after screen consent and before capture; fresh trust permits ordinary use", async () => {
  await trusted(); duringConsent = async () => { duringConsent = async () => {}; await deps.store.save(JSON.stringify(scenario([{ kind: "screen" }, { kind: "screen" }])), ctx); };
  await expect(run()).rejects.toThrow(/trust|changed/); expect(screen.capture).not.toHaveBeenCalled();
  await deps.store.trust("ordinary", ctx); expect((await run()).completed).toBe(2);
});
it("refuses a disk edit during capture before exposing its output and allows a newly trusted replay", async () => {
  await trusted(); duringCapture = async () => { duringCapture = async () => {}; await deps.store.save(JSON.stringify(scenario([{ kind: "screen" }, { kind: "screen" }])), ctx); };
  await expect(run()).rejects.toThrow(/trust|changed/); await deps.store.trust("ordinary", ctx); expect((await run()).completed).toBe(2);
});
it("masks sentinel names and values across result, approval payloads, dispatch trace, denial state and durable store", async () => {
  await trusted(); const result = await run(); const disk = readFileSync(join(root, "scenarios/store.json"), "utf8");
  const all = JSON.stringify({ result, requests, payloads, trace, gate, disk }); expect(all).not.toContain(sentinel); expect(all).not.toContain("inert-password-value");
  expect(result.text).toContain("redacted"); expect(result.untrusted).toBe(true); expect(readdirSync(root)).toEqual(["scenarios"]);
  expect(disk).not.toContain("elements"); expect(disk).not.toContain("Ordinary city");
});
it("enforces runtime tool policy before capture and allows exact screen.elements admission", async () => {
  await trusted(); ctx.toolFilter = name => name === "screen"; await expect(run()).rejects.toThrow(); expect(screen.capture).not.toHaveBeenCalled();
  ctx.toolFilter = name => name === "screen.elements"; expect((await run()).completed).toBe(1);
});
it.each(["darwin", "win32"])("refuses unsupported %s before capture and accepts ordinary Linux", async platform => {
  await trusted(); screen.platform = () => platform; await expect(run()).rejects.toThrow(/Linux/); expect(screen.capture).not.toHaveBeenCalled();
  screen.platform = () => "linux"; expect((await run()).completed).toBe(1);
});
it("preserves live dispatch denial and cancellation before desktop access", async () => {
  await trusted(); deps.dispatchGuard = () => Error("Policy refused");
  await expect(run()).rejects.toThrow(); expect(screen.target).not.toHaveBeenCalled();
  deps.dispatchGuard = () => null; ctx.signal = AbortSignal.abort(); await expect(run()).rejects.toThrow(); expect(screen.capture).not.toHaveBeenCalled();
  ctx.signal = new AbortController().signal; expect((await run()).completed).toBe(1);
});
it.each(["disabled browser replay", "user profile", "both"])("accepts screen-only with %s without querying or starting Chromium", async restriction => {
  await trusted();
  deps.backend.scenarioReplayAllowed = vi.fn(() => restriction === "user profile");
  if (restriction !== "disabled browser replay") deps.policy = { ...deps.policy, userProfile: true };
  const result = await run();
  expect(result.completed).toBe(1); expect(result.text).toContain("Ordinary city");
  expect(screen.capture).toHaveBeenCalledTimes(1); expect(requests).toHaveLength(1);
  expect(deps.backend.scenarioReplayAllowed).not.toHaveBeenCalled();
  expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
});
it.each(["disabled browser replay", "user profile", "both"])("keeps mixed scenarios refused with %s before screen capture or Chromium startup", async restriction => {
  await trusted([{ kind: "screen" }, { kind: "navigate", url: "https://example.test/" }]);
  deps.backend.scenarioReplayAllowed = vi.fn(() => restriction === "user profile");
  if (restriction !== "disabled browser replay") deps.policy = { ...deps.policy, userProfile: true };
  await expect(run()).rejects.toThrow(/agent-owned browser/);
  expect(screen.capture).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
});
it("keeps screen gate and content trust enforced when browser replay is unavailable", async () => {
  await trusted(); deps.backend.scenarioReplayAllowed = () => false; deps.policy = { ...deps.policy, userProfile: true };
  screen.enabled = false; await expect(run()).rejects.toThrow(/screen.*disabled/i);
  expect(screen.capture).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  screen.enabled = true; expect((await run()).completed).toBe(1);
  await deps.store.save(JSON.stringify(scenario([{ kind: "screen" }, { kind: "screen" }])), ctx);
  await expect(run()).rejects.toThrow(/trust/); expect(screen.capture).toHaveBeenCalledTimes(1);
  await deps.store.trust("ordinary", ctx); expect((await run()).completed).toBe(2);
  expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
});

it.each(["disabled browser replay", "user profile"])("empty scenario with %s never reaches Chromium session", async restriction => {
  await trusted([]);
  deps.backend.scenarioReplayAllowed = vi.fn(() => restriction === "user profile");
  if (restriction === "user profile") deps.policy = { ...deps.policy, userProfile: true };
  await expect(run()).rejects.toThrow(/agent-owned browser/);
  expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
  expect(screen.capture).not.toHaveBeenCalled();
});

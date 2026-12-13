/** Simulated: production replay/tools/approval funnel with an agent-backend fixture. */
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../approval/approval-gate.js";
import { approvalRequestPayload } from "../sidecar/approval-payload.js";
import { createScenarioReplay, SCENARIO_REPLAY_LIMITS, type ScenarioReplayDependencies } from "../tools/browser/scenario-replay.js";
import type { ToolContext } from "../tools/tool-registry.js";
import type { ScenarioContract, ScenarioStep } from "../tools/browser/scenario-contract.js";
import { setOfflineNetwork, resetOfflineNetworkForTests } from "../llm/offline-network.js";
const sentinel = "InertScenarioSentinel987654";
const url = "http://127.0.0.1:1234/";
let deps: ScenarioReplayDependencies, ctx: ToolContext, scenario: ScenarioContract, child: any, requests: ApprovalRequest[], payloads: unknown[], sinks: unknown[];
let deny: string | undefined, names: string[], secrets: { label: string; value: string }[], trusted: boolean;
beforeEach(() => {
  requests = []; payloads = []; sinks = []; names = ["Send"]; secrets = []; deny = undefined; trusted = true;
  scenario = { version: 1, name: "ordinary", createdAt: "2026-12-13T00:00:00.000Z", params: [], steps: [{ kind: "navigate", url }, { kind: "click", target: { role: "button", name: "Send" } }, { kind: "navigate", url: url + "done" }] };
  ctx = { sessionId: "ordinary", workingDir: "D:/project with spaces città/subproject", stepIndex: 0, signal: new AbortController().signal };
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: request.tool !== deny }); } });
  child = {
    ensureReady: vi.fn(async () => {}), shutdown: vi.fn(async () => { secrets = []; }),
    scenarioReplayDownloadAttempts: () => 0, scenarioReplaySecrets: () => secrets, retainScenarioSecret: (value: string) => secrets.push({ label: "scenario", value }),
    currentUrl: vi.fn(async () => url), hasRef: vi.fn(async () => true),
    snapshot: vi.fn(async () => ({ url, title: "ordinary", digest: "snapshot", refs: ["e1", "e2"], text: names.map((name, i) => `- button [ref=e${i + 1}]: ${name}`).join("\n") + '\n- textbox [ref=e9]: City\n' + (secrets[0]?.value ?? "") })),
    tabs: vi.fn(async () => ({ tabs: [{ index: 0, url, title: "ordinary", active: true }] })),
    describeRef: vi.fn(async (ref: string) => ref === "e9" ? ({ role: "textbox", name: "City", tag: "input", type: "password", inputType: "password", pageUrl: url }) : ({ role: "button", name: names[Number(ref.slice(1)) - 1], tag: "button", isSubmit: true, pageUrl: url })),
    navigate: vi.fn(async (input: { url: string; redirectGuard?: (url: string) => Promise<void> }) => ({ url: input.url, title: "ordinary" })),
    click: vi.fn(async () => ({ clickedRef: "e1" })), type: vi.fn(async (input: { text: string }) => ({ typedLength: input.text.length })),
  };
  const backend = { ...child, scenarioReplayAllowed: () => true, createScenarioReplaySession: vi.fn(async () => child) };
  deps = { backend: backend as never, store: { get: vi.fn(async () => ({ scenario, hash: "a".repeat(64), trusted })) } as never,
    dangerous: { approvalRequired: true, approvals: gate }, policy: { blockedDomains: [], allowedDomains: ["127.0.0.1"] },
    checkRead: vi.fn(async () => null), onDispatch: (name, args) => { sinks.push([name, args]); }, dispatchGuard: (name, args) => { sinks.push([name, args]); return null; }, onUntrustedOutput: source => { sinks.push(source); }, requestParameter: async () => sentinel };
});
afterEach(() => { resetOfflineNetworkForTests(); vi.useRealTimers(); });
const run = () => createScenarioReplay(deps).run("ordinary", ctx);
const safe = (result?: unknown) => expect(JSON.stringify({ requests, payloads, sinks, result, scenario })).not.toContain(sentinel);
it("accepts ordinary navigation/click through real tools, scoped callbacks and live approval projection", async () => {
  const result = await run(); expect(result.completed).toBe(3); expect(child.click).toHaveBeenCalledTimes(1); expect(child.shutdown).toHaveBeenCalledTimes(1);
  expect(payloads.some((value: any) => value.tool === "browser.click" && value.category === "browser_commit")).toBe(true); expect(result.untrusted).toBe(true);
});
it("a denial stops later steps and ordinary approval permits human retry", async () => {
  deny = "browser.click"; await expect(run()).rejects.toThrow(); expect(child.navigate).toHaveBeenCalledTimes(1); expect(child.click).not.toHaveBeenCalled();
  deny = undefined; deps.dangerous.approvals.clearSessionGrants(ctx.sessionId); expect((await run()).completed).toBe(3);
});
it("refuses an ambiguous live target without acting, and accepts a unique ordinary target", async () => {
  names = ["Send", "Send"]; await expect(run()).rejects.toThrow(); expect(child.click).not.toHaveBeenCalled(); names = ["Send"]; expect((await run()).completed).toBe(3);
});
it.each(["personal", "policy"])("refuses %s browser ownership and accepts the agent fixture", async kind => {
  if (kind === "personal") deps.backend.scenarioReplayAllowed = () => false; else deps.policy = { ...deps.policy, userProfile: true };
  await expect(run()).rejects.toThrow(/agent-owned/); expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
  deps.backend.scenarioReplayAllowed = () => true; deps.policy = { ...deps.policy, userProfile: false }; expect((await run()).completed).toBe(3);
});
it.each(["blocked", "offline", "egress"])("refuses %s URL admission before navigate and accepts ordinary use", async kind => {
  if (kind === "blocked") deps.policy = { blockedDomains: ["127.0.0.1"], allowedDomains: [] };
  if (kind === "offline") { setOfflineNetwork(true); scenario.steps[0] = { kind: "navigate", url: "https://example.test/" }; }
  if (kind === "egress") deps.dispatchGuard = () => Error("folder refuses browser egress");
  await expect(run()).rejects.toThrow(); expect(child.navigate).not.toHaveBeenCalled();
  resetOfflineNetworkForTests(); deps.policy = { blockedDomains: [], allowedDomains: ["127.0.0.1"] }; deps.dispatchGuard = () => null; scenario.steps[0] = { kind: "navigate", url }; expect((await run()).completed).toBe(3);
});
it("changed trust between steps stops subsequent actions and fresh trust permits ordinary use", async () => {
  child.navigate.mockImplementationOnce(async (input: { url: string }) => { trusted = false; return { url: input.url, title: "ordinary" }; });
  await expect(run()).rejects.toThrow(/trust|changed/); expect(child.click).not.toHaveBeenCalled(); trusted = true; expect((await run()).completed).toBe(3);
});
function parameter() { scenario.params = [{ name: "credential", secret: true }]; scenario.steps = [{ kind: "navigate", url }, { kind: "type", target: { role: "textbox", name: "City" }, param: "credential" }]; }
it("keeps secret parameters out of trace/approval payload/store/result sinks and uses browser_secret", async () => {
  parameter(); const result = await run(); expect(child.type).toHaveBeenCalledTimes(1);
  expect(requests.some(r => r.category === "browser_secret")).toBe(true); safe(result);
});
it("cancelled parameter never types or enters any sink; ordinary input remains usable", async () => {
  parameter(); deps.requestParameter = async () => null; await expect(run()).rejects.toThrow(); expect(child.type).not.toHaveBeenCalled(); safe();
  deps.requestParameter = async () => sentinel; expect((await run()).completed).toBe(2); safe();
});
it("late parameter after the five-minute deadline never reaches type, trace, payload or store", async () => {
  vi.useFakeTimers(); parameter(); let answer!: (value: string) => void; let entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; }); deps.requestParameter = () => { entered(); return new Promise(resolve => { answer = resolve; }); };
  const pending = run(); const rejected = expect(pending).rejects.toThrow(/cancelled|time limit/); await ready;
  await vi.advanceTimersByTimeAsync(SCENARIO_REPLAY_LIMITS.parameterInputMs); await rejected; answer(sentinel); await Promise.resolve();
  expect(child.type).not.toHaveBeenCalled(); safe(); expect(child.shutdown).toHaveBeenCalled();
});
it("enforces 200 steps while permitting exactly 200 ordinary steps", async () => {
  scenario.steps = Array.from({ length: 201 }, () => ({ kind: "navigate", url }) as ScenarioStep); await expect(run()).rejects.toThrow(); expect(child.navigate).not.toHaveBeenCalled();
  scenario.steps.pop(); expect((await run()).completed).toBe(200);
});
it("bounds Unicode output to 16 KiB with whole lines and central host-secret masking", async () => {
  scenario.steps = []; deps.knownSecrets = () => [{ label: "host-credential", value: sentinel }];
  child.snapshot.mockResolvedValue({ url, title: "ordinary", digest: "snapshot", refs: [], text: sentinel + "\n" + Array(400).fill("città 界".repeat(20)).join("\n") });
  const result = await run(); expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(16384); expect(result.text).toContain("truncated"); safe(result);
});
it("cancels the turn and releases only the replay child, without an automatic retry", async () => {
  const controller = new AbortController(); ctx.signal = controller.signal;
  child.navigate.mockImplementationOnce(async () => { controller.abort(); return { url, title: "ordinary" }; });
  await expect(run()).rejects.toThrow(/cancelled/); expect(child.click).not.toHaveBeenCalled(); expect(child.shutdown).toHaveBeenCalled(); expect(child.navigate).toHaveBeenCalledTimes(1);
});
it("enforces the fixed 60-second execution ceiling and cleans up a blocked backend", async () => {
  vi.useFakeTimers(); let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  child.navigate.mockImplementationOnce(async () => { entered(); await new Promise<void>(resolve => { release = resolve; }); return { url, title: "ordinary" }; });
  child.shutdown.mockImplementation(async () => { release?.(); secrets = []; });
  const pending = run(), rejected = expect(pending).rejects.toThrow(/cancelled|time limit/); await ready;
  await vi.advanceTimersByTimeAsync(SCENARIO_REPLAY_LIMITS.totalMs); await rejected;
  expect(child.click).not.toHaveBeenCalled(); expect(child.shutdown).toHaveBeenCalled();
});

it("ordinary non-secret parameters may appear in approval previews and the returned page", async () => {
  scenario.params = [{ name: "city", secret: false }];
  scenario.steps = [{ kind: "navigate", url }, { kind: "type", target: { role: "textbox", name: "City" }, param: "city", pressEnter: true }];
  child.describeRef.mockResolvedValue({ role: "textbox", name: "City", tag: "input", type: "text", inputType: "text", inForm: true, editable: true, pageUrl: url });
  child.snapshot.mockImplementation(async () => ({ url, title: "ordinary", digest: "snapshot", refs: ["e9"], text: '- textbox [ref=e9]: City\n' + (child.type.mock.calls.length ? sentinel : "") }));
  const result = await run(); expect(result.text).toContain(sentinel); expect(sinks.some(value => JSON.stringify(value).includes(sentinel))).toBe(true);
  expect(requests.some(r => r.category === "browser_commit" && r.preview?.includes(sentinel))).toBe(true);
});

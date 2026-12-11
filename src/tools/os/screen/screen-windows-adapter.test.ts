import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import { approvalRequestPayload } from "../../../sidecar/approval-payload.js";
import type { ToolContext } from "../../tool-registry.js";
import { createWindowsScreenAdapter, type WindowsScreenDependencies } from "./screen-windows-adapter.js";
const sentinel = "InertWindowsCredential9m";
const target = { sessionId: "fixture", appId: "fixture.editor", generation: "window:1", pid: 12345, window: 123456 };
let ctx: ToolContext, deps: WindowsScreenDependencies, requests: ApprovalRequest[], payloads: unknown[], deny: boolean;
const row = { path: [0], role: "Edit", name: "Ordinary city", value: "Città", x: 1, y: 1, width: 100, height: 20, actions: [], enabled: true };
const envelope = (elements = [row]) => JSON.stringify({ snapshot: { version: 1, sessionId: "fixture", appId: "fixture.editor", generation: "window:1", elements }, truncated: false });
beforeEach(() => {
  requests = []; payloads = []; deny = false;
  ctx = { sessionId: "fixture", workingDir: "C:/project with spaces/nested", stepIndex: 0, signal: new AbortController().signal };
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: !deny, grant: "category" }); } });
  deps = { enabled: true, approval: { approvalRequired: true, approvals: gate }, platform: () => "win32", target: vi.fn(() => target), identity: vi.fn(async () => "fixed-native-identity"), capture: vi.fn(async () => envelope()) };
});
it.each([undefined, false])("keeps enabled=%s inert before native access, then accepts opt-in", async enabled => {
  deps.enabled = enabled; await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/disabled/);
  expect(deps.target).not.toHaveBeenCalled(); expect(deps.identity).not.toHaveBeenCalled(); expect(deps.capture).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  deps.enabled = true; expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});
it.each([1, 2, 3, 4, 5])("asks one-shot screen_capture for every capture at level %s", async level => {
  deps.approval.approvals!.setLevel(level); const adapter = createWindowsScreenAdapter(deps);
  await adapter.snapshot(ctx); await adapter.snapshot(ctx);
  expect(requests).toHaveLength(2); for (const r of requests) expect(r).toMatchObject({ category: "screen_capture", askEveryLevel: true, oneShot: true });
  expect(deps.capture).toHaveBeenCalledTimes(2);
});
it.each(["darwin", "linux"])("refuses unsupported %s before native access and accepts Windows", async platform => {
  deps.platform = () => platform; await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/Windows/);
  expect(deps.target).not.toHaveBeenCalled(); deps.platform = () => "win32"; expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).untrusted).toBe(true);
});
it.each(["pid", "window", "generation"] as const)("refuses changed host %s after consent and accepts unchanged identity", async field => {
  let n = 0; deps.target = () => ++n === 1 ? target : { ...target, [field]: field === "generation" ? "changed" : target[field] + 1 };
  await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/changed|refused/i); expect(deps.capture).not.toHaveBeenCalled();
  deps.target = () => target; expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});
it.each([2, 3])("refuses changed native identity at read %s and accepts stable process", async change => {
  let n = 0; deps.identity = async () => ++n >= change ? "changed" : "fixed";
  await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  deps.identity = async () => "fixed"; expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).untrusted).toBe(true);
});
it("keeps human Deny binding despite smart low and permits a fresh human decision next turn", async () => {
  const gate = deps.approval.approvals!, review = vi.fn(async () => ({ risk: "low" as const, reason: "inert" })); gate.setRiskReviewer({ enabled: () => true, review }); deny = true;
  await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(); deny = false; await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  expect(requests).toHaveLength(1); expect(deps.capture).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled();
  gate.clearSessionGrants(ctx.sessionId); expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).untrusted).toBe(true);
});
it("omits sensitive values and masks complete names before returning untrusted bounded data", async () => {
  vi.stubEnv("OPENAI_API_KEY", sentinel);
  try {
    deps.capture = async () => envelope([{ ...row, name: sentinel, value: sentinel }, { ...row, role: "Password", value: "inert-password-value" }]);
    const result = await createWindowsScreenAdapter(deps).snapshot(ctx);
    expect(JSON.stringify({ result, requests, payloads })).not.toContain(sentinel); expect(JSON.stringify(result)).not.toContain("inert-password-value");
    expect(result.snapshot.elements[0]?.name).toContain("redacted"); expect(result.snapshot.elements.every(e => e.value === undefined)).toBe(true);
  } finally { vi.unstubAllEnvs(); }
});
it.each(["bad JSON", "oversized", "wrong owner"])("refuses %s and permits an ordinary capture afterwards", async kind => {
  deps.capture = async () => kind === "bad JSON" ? "{" : kind === "oversized" ? "x".repeat(65537) : envelope().replace('"fixture"', '"other-session"');
  await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(); deps.capture = async () => envelope();
  expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});
it("honors cancellation before capture and after a delayed capture", async () => {
  ctx.signal = AbortSignal.abort(); await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(); expect(deps.target).not.toHaveBeenCalled();
  const controller = new AbortController(); ctx.signal = controller.signal; deps.capture = async () => { controller.abort(); return envelope(); };
  await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(); ctx.signal = new AbortController().signal; deps.capture = async () => envelope(); expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).untrusted).toBe(true);
});
it("refuses credential-bearing owner metadata before helper or approval and permits ordinary owner metadata", async () => {
  vi.stubEnv("OPENAI_API_KEY", sentinel);
  try {
    deps.target = () => ({ ...target, appId: sentinel });
    await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
    expect(requests).toEqual([]); expect(deps.identity).not.toHaveBeenCalled(); expect(deps.capture).not.toHaveBeenCalled();
    deps.target = () => target; expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).untrusted).toBe(true);
  } finally { vi.unstubAllEnvs(); }
});
it("refuses unverifiable native identity and permits a fresh verified identity", async () => {
  deps.identity = async () => ""; await expect(createWindowsScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(); expect(deps.capture).not.toHaveBeenCalled();
  deps.identity = async () => "fixed"; expect((await createWindowsScreenAdapter(deps).snapshot(ctx)).untrusted).toBe(true);
});

it("replays a recorded own-window UIA tree through the common bounds and masking contract", async () => {
  const recording = JSON.parse(readFileSync(new URL("./fixtures/windows-uia-recording.json", import.meta.url), "utf8"));
  const value = recording.payload; Object.assign(value.snapshot, { sessionId: target.sessionId, appId: target.appId, generation: target.generation });
  deps.capture = async () => JSON.stringify(value);
  const result = await createWindowsScreenAdapter(deps).snapshot(ctx);
  expect(result.snapshot.elements.some(e => e.name === "Ordinary city")).toBe(true);
  expect(result.snapshot.elements.every(e => e.actions.length === 0)).toBe(true);
});

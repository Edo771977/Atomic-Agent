import { withApprovalPresentation } from "../../../approval/approval-presentation.js";
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import { approvalRequestPayload } from "../../../sidecar/approval-payload.js";
import type { ToolContext } from "../../tool-registry.js";
import { currentApprovalPresentation } from "../../../approval/approval-presentation.js";
import { requireApproval, type DangerousToolOptions } from "../../../approval/dangerous-tool.js";
import { maskSecrets, knownSecretsFromEnv } from "../../../error-reporting/secret-detector.js";
import { parseScreenElementSnapshot, type ScreenSnapshotOwner } from "./screen-element-contract.js";
// Test-only executable specification. No native default, registration or public API.
interface WindowsScreenTarget extends ScreenSnapshotOwner { pid: number; window: number }
interface WindowsScreenDependencies {
  enabled?: boolean;
  approval: DangerousToolOptions;
  target: (ctx: ToolContext) => WindowsScreenTarget;
  /** Host-only fixture seams. No model or persisted scenario authority. */
  platform?: () => string;
  identity: (target: WindowsScreenTarget, signal: AbortSignal) => Promise<string>;
  capture: (target: WindowsScreenTarget, signal: AbortSignal) => Promise<string>;
}
const refused = () => Error("Windows UIA snapshot refused; target, process or bounded data changed. Ask the human to select the window and retry.");
function admitted(target: WindowsScreenTarget, ctx: ToolContext): WindowsScreenTarget {
  if (!target || Object.keys(target).sort().join() !== "appId,generation,pid,sessionId,window" || target.sessionId !== ctx.sessionId ||
      ![target.sessionId, target.appId, target.generation].every(v => typeof v === "string" && v.length > 0 && v.length <= 200 && maskSecrets(v, knownSecretsFromEnv()) === v && !/[\x00-\x1f\x7f]/.test(v)) ||
      !Number.isSafeInteger(target.pid) || target.pid < 1 || !Number.isSafeInteger(target.window) || target.window < 1 || target.window > 0xffffffff) throw refused();
  return Object.freeze({ sessionId: target.sessionId, appId: target.appId, generation: target.generation, pid: target.pid, window: target.window });
}
function createWindowsScreenFixture(deps: WindowsScreenDependencies) {
  if (typeof deps.target !== "function" || deps.approval?.approvalRequired !== true || !deps.approval.approvals) throw refused();
  return { async snapshot(ctx: ToolContext) {
    if (deps.enabled !== true) throw Error("Windows UIA backend is disabled.");
    if ((deps.platform?.() ?? process.platform) !== "win32") throw Error("UIA accessibility backend is supported only on Windows; ask the human for a supported host.");
    ctx.signal.throwIfAborted(); const target = admitted(deps.target(ctx), ctx);
    const { identity, capture } = deps;
    const before = await identity(target, ctx.signal); ctx.signal.throwIfAborted();
    if (typeof before !== "string" || !before || before.length > 4096) throw refused();
    const verify = async () => { ctx.signal.throwIfAborted(); if (JSON.stringify(admitted(deps.target(ctx), ctx)) !== JSON.stringify(target) || await identity(target, ctx.signal) !== before) throw refused(); ctx.signal.throwIfAborted(); };
    const parent = currentApprovalPresentation();
    const parentMask = parent?.captureMask();
    await withApprovalPresentation({ captureMask: () => { const secrets = knownSecretsFromEnv(); return text => maskSecrets(parentMask?.(text) ?? text, secrets); },
      beginWait: parent?.beginWait ?? (() => () => {}) }, () => requireApproval(deps.approval, { sessionId: ctx.sessionId, tool: "screen.elements", category: "screen_capture", askEveryLevel: true,
      reason: "Read only this host-selected Windows UIA window; no input or screenshot storage", workdir: ctx.workingDir,
      preview: `${maskSecrets(target.appId, knownSecretsFromEnv())}; PID ${target.pid}; window ${target.window}` }, ctx.signal, true));
    await verify(); const raw = await capture(target, ctx.signal); await verify();
    if (typeof raw !== "string" || raw.length > 65536 || Buffer.byteLength(raw) > 65536) throw refused();
    let value: Record<string, unknown>; try { value = JSON.parse(raw) as Record<string, unknown>; } catch { throw refused(); }
    if (!value || Object.keys(value).sort().join() !== "snapshot,truncated" || typeof value.truncated !== "boolean") throw refused();
    const snapshot = parseScreenElementSnapshot(JSON.stringify(value.snapshot), { sessionId: target.sessionId, appId: target.appId, generation: target.generation }); if (!snapshot) throw refused();
    return Object.freeze({ snapshot, truncated: value.truncated, untrusted: true as const });
  } };
}

const sentinel = "InertWindowsCredential9m";
const target = { sessionId: "fixture", appId: "fixture.editor", generation: "window:1", pid: 12345, window: 123456 };
let ctx: ToolContext, deps: WindowsScreenDependencies, requests: ApprovalRequest[], payloads: unknown[], deny: boolean;
const row = { path: [0], role: "Edit", name: "Ordinary city", value: "Città", x: 1, y: 1, width: 100, height: 20, actions: [], enabled: true };
const envelope = (elements: Array<Omit<typeof row, "value"> & { value?: string }> = [row]) => JSON.stringify({ snapshot: { version: 1, sessionId: "fixture", appId: "fixture.editor", generation: "window:1", elements }, truncated: false });
beforeEach(() => {
  requests = []; payloads = []; deny = false;
  ctx = { sessionId: "fixture", workingDir: "C:/project with spaces/nested", stepIndex: 0, signal: new AbortController().signal };
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: !deny, grant: "category" }); } });
  deps = { enabled: true, approval: { approvalRequired: true, approvals: gate }, platform: () => "win32", target: vi.fn(() => target), identity: vi.fn(async () => "fixed-native-identity"), capture: vi.fn(async () => envelope()) };
});
it.each([undefined, false])("keeps enabled=%s inert before native access, then accepts opt-in", async enabled => {
  deps.enabled = enabled; await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(/disabled/);
  expect(deps.target).not.toHaveBeenCalled(); expect(deps.identity).not.toHaveBeenCalled(); expect(deps.capture).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  deps.enabled = true; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});
it.each([1, 2, 3, 4, 5])("asks one-shot screen_capture for every capture at level %s", async level => {
  deps.approval.approvals!.setLevel(level); const adapter = createWindowsScreenFixture(deps);
  await adapter.snapshot(ctx); await adapter.snapshot(ctx);
  expect(requests).toHaveLength(2); for (const r of requests) expect(r).toMatchObject({ category: "screen_capture", askEveryLevel: true, oneShot: true });
  expect(deps.capture).toHaveBeenCalledTimes(2);
});
it.each(["darwin", "linux"])("refuses unsupported %s before native access and accepts Windows", async platform => {
  deps.platform = () => platform; await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(/Windows/);
  expect(deps.target).not.toHaveBeenCalled(); deps.platform = () => "win32"; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
});
it.each(["pid", "window", "generation"] as const)("refuses changed host %s after consent and accepts unchanged identity", async field => {
  let n = 0; deps.target = () => ++n === 1 ? target : { ...target, [field]: field === "generation" ? "changed" : target[field] + 1 };
  await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(/changed|refused/i); expect(deps.capture).not.toHaveBeenCalled();
  deps.target = () => target; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});
it.each([2, 3])("refuses changed native identity at read %s and accepts stable process", async change => {
  let n = 0; deps.identity = async () => ++n >= change ? "changed" : "fixed";
  await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow();
  deps.identity = async () => "fixed"; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
});
it("keeps human Deny binding despite smart low and permits a fresh human decision next turn", async () => {
  const gate = deps.approval.approvals!, review = vi.fn(async () => ({ risk: "low" as const, reason: "inert" })); gate.setRiskReviewer({ enabled: () => true, review }); deny = true;
  await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(); deny = false; await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow();
  expect(requests).toHaveLength(1); expect(deps.capture).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled();
  gate.clearSessionGrants(ctx.sessionId); expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
});
it("omits sensitive values and masks complete names before returning untrusted bounded data", async () => {
  vi.stubEnv("OPENAI_API_KEY", sentinel);
  try {
    deps.capture = async () => envelope([{ ...row, name: sentinel, value: sentinel }, { ...row, role: "Password", value: "inert-password-value" }]);
    const result = await createWindowsScreenFixture(deps).snapshot(ctx);
    expect(JSON.stringify({ result, requests, payloads })).not.toContain(sentinel); expect(JSON.stringify(result)).not.toContain("inert-password-value");
    expect(result.snapshot.elements[0]?.name).toContain("redacted"); expect(result.snapshot.elements.every(e => e.value === undefined)).toBe(true);
  } finally { vi.unstubAllEnvs(); }
});
it.each(["bad JSON", "oversized", "wrong owner"])("refuses %s and permits an ordinary capture afterwards", async kind => {
  deps.capture = async () => kind === "bad JSON" ? "{" : kind === "oversized" ? "x".repeat(65537) : envelope().replace('"fixture"', '"other-session"');
  await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(); deps.capture = async () => envelope();
  expect((await createWindowsScreenFixture(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});
it("honors cancellation before capture and after a delayed capture", async () => {
  ctx.signal = AbortSignal.abort(); await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(); expect(deps.target).not.toHaveBeenCalled();
  const controller = new AbortController(); ctx.signal = controller.signal; deps.capture = async () => { controller.abort(); return envelope(); };
  await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(); ctx.signal = new AbortController().signal; deps.capture = async () => envelope(); expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
});
it("refuses credential-bearing owner metadata before helper or approval and permits ordinary owner metadata", async () => {
  vi.stubEnv("OPENAI_API_KEY", sentinel);
  try {
    deps.target = () => ({ ...target, appId: sentinel });
    await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow();
    expect(requests).toEqual([]); expect(deps.identity).not.toHaveBeenCalled(); expect(deps.capture).not.toHaveBeenCalled();
    deps.target = () => target; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
  } finally { vi.unstubAllEnvs(); }
});
it("refuses unverifiable native identity and permits a fresh verified identity", async () => {
  deps.identity = async () => ""; await expect(createWindowsScreenFixture(deps).snapshot(ctx)).rejects.toThrow(); expect(deps.capture).not.toHaveBeenCalled();
  deps.identity = async () => "fixed"; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
});

it("replays a recorded own-window UIA tree through the common bounds and masking contract", async () => {
  const recording = JSON.parse(readFileSync(new URL("./fixtures/windows-uia-recording.json", import.meta.url), "utf8"));
  const value = recording.payload; Object.assign(value.snapshot, { sessionId: target.sessionId, appId: target.appId, generation: target.generation });
  deps.capture = async () => JSON.stringify(value);
  const result = await createWindowsScreenFixture(deps).snapshot(ctx);
  expect(result.snapshot.elements.some(e => e.name === "Ordinary city")).toBe(true);
  expect(result.snapshot.elements.every(e => e.actions.length === 0)).toBe(true);
});

it("masks credential-bearing workdirs in approvals and denial state without rejecting an ordinary window", async () => {
  vi.stubEnv("OPENAI_API_KEY", sentinel); ctx.workingDir = `C:/ordinary project/${sentinel}`;
  try {
    const result = await createWindowsScreenFixture(deps).snapshot(ctx);
    expect(result.snapshot.elements[0]?.value).toBe("Città");
    expect(JSON.stringify({ result, requests, payloads, gate: deps.approval.approvals })).not.toContain(sentinel);
    expect(requests[0]?.workdir).toContain("redacted");
  } finally { vi.unstubAllEnvs(); }
});
it("composes the parent's replay presentation mask and wait boundary without a session-wide mask", async () => {
  const parentSecret = "ParentOnlyInertSecret93m"; ctx.workingDir = `C:/ordinary/${parentSecret}`; let waits = 0;
  await withApprovalPresentation({ captureMask: () => text => text.replaceAll(parentSecret, "[redacted:parent]"), beginWait: () => { waits++; return () => {}; } }, () => createWindowsScreenFixture(deps).snapshot(ctx));
  expect(JSON.stringify({ requests, payloads })).not.toContain(parentSecret); expect(waits).toBeGreaterThan(0);
  ctx.workingDir = "C:/ordinary"; expect((await createWindowsScreenFixture(deps).snapshot(ctx)).untrusted).toBe(true);
});

interface UiaFixtureNode { pid: number; isPassword: boolean; id: string; name: () => string; value?: () => string; children: UiaFixtureNode[]; hidden?: boolean }
function projectUiaFixture(root: UiaFixtureNode) {
  if (root.pid !== target.pid) throw Error("Fixture window changed");
  const queue = [{ node: root, path: [] as number[] }], elements: Array<Omit<typeof row, "value"> & { value?: string }> = []; let visited = 0, truncated = false;
  while (queue.length && visited < 2000 && elements.length < 200) {
    const { node, path } = queue.shift()!; visited++;
    if (node.pid !== target.pid || node.isPassword) continue;
    const name = node.name();
    if (/password|passphrase|secret|token|api.?key|access.?key|private.?key|one.?time|card.?number|cvc|cvv|\bpin\b/i.test(name + " " + node.id)) continue;
    if (!node.hidden) { const value = node.value?.(); const admitted = value === undefined || value.length > 1024 || Buffer.byteLength(value) > 1024 ? undefined : value;
      if (value !== undefined && admitted === undefined) truncated = true;
      elements.push({ ...row, path, name: name.length <= 120 ? name : "[name omitted: length]", value: admitted });
    }
    if (path.length < 14) { for (const [index, child] of node.children.slice(0, 200).entries()) { if (queue.length >= 2000) { truncated = true; break; } queue.push({ node: child, path: [...path, index] }); } if (node.children.length > 200) truncated = true; }
    else if (node.children.length) truncated = true;
  }
  if (queue.length) truncated = true;
  let raw = envelope(elements);
  while (Buffer.byteLength(raw) > 65536 && elements.length) { elements.pop(); truncated = true; raw = envelope(elements); }
  return { raw, visited, truncated };
}
const fixtureNode = (name = "Ordinary city", value = "Città"): UiaFixtureNode => ({ pid: target.pid, isPassword: false, id: "", name: () => name, value: () => value, children: [] });
it("simulated UIA never reads password names, sensitive values or other-process descendants", async () => {
  const root = fixtureNode(), password = fixtureNode(), foreign = fixtureNode(); password.isPassword = true; password.name = () => { throw Error("Password name read"); }; foreign.pid++;
  foreign.name = () => { throw Error("Foreign process content read"); };
  const keys = ["API key", "Access key", "Private key", "API token"].map(label => ({ ...fixtureNode(label), value: () => { throw Error("Sensitive value read"); } }));
  root.children = [password, foreign, ...keys, fixtureNode("Plain field", "ordinary")];
  const projected = projectUiaFixture(root); deps.capture = async () => projected.raw;
  const result = await createWindowsScreenFixture(deps).snapshot(ctx);
  expect(result.snapshot.elements.map(e => e.name)).toEqual(["Ordinary city", "Plain field"]);
  expect(result.snapshot.elements[1]?.value).toBe("ordinary");
});
it.each(["elements", "depth", "visits", "envelope", "value"])("simulated UIA keeps #548 %s bounds and a normal capture readable", async mode => {
  const root = fixtureNode();
  if (mode === "elements" || mode === "envelope") root.children = Array.from({ length: 201 }, () => fixtureNode("ordinary", mode === "envelope" ? "x".repeat(1024) : ""));
  if (mode === "depth") { let previous = root; for (let i = 0; i < 20; i++) { const next = fixtureNode(); previous.children = [next]; previous = next; } }
  if (mode === "visits") { root.hidden = true; root.children = Array(200).fill(root); }
  if (mode === "value") root.value = () => "x".repeat(1025);
  const projected = projectUiaFixture(root); expect(projected.truncated).toBe(true); expect(projected.visited).toBeLessThanOrEqual(2000); expect(Buffer.byteLength(projected.raw)).toBeLessThanOrEqual(65536);
  deps.capture = async () => projected.raw; const result = await createWindowsScreenFixture(deps).snapshot(ctx);
  expect(result.snapshot.elements.length).toBeLessThanOrEqual(200); expect(result.snapshot.elements.every(e => e.path.length <= 14)).toBe(true);
  deps.capture = async () => envelope(); expect((await createWindowsScreenFixture(deps).snapshot(ctx)).snapshot.elements[0]?.value).toBe("Città");
});

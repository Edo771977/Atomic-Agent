import { linuxScreenEnvironment } from "./screen-linux-atspi.js";
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import type { ToolContext } from "../../tool-registry.js";
import { createLinuxScreenAdapter, linuxScreenExecutableAllowed, type LinuxScreenDependencies } from "./screen-linux-adapter.js";
import { SCREEN_ELEMENTS_CAPABILITY } from "./screen-element-contract.js";
import { SCENARIO_CAPABILITY } from "../../browser/scenario-contract.js";
const target = { sessionId: "fixture", appId: "fixture.editor", generation: "window:1", pid: 12345, window: 0 };
const ctx: ToolContext = { sessionId: "fixture", workingDir: "/project", stepIndex: 0, signal: new AbortController().signal };
const element = { path: [0], role: "text", name: "Ordinary city", value: "a/b // 1/2 react/jsx-runtime https://example.test ".repeat(4), x: 1, y: 1, width: 100, height: 20, actions: [], enabled: true };
const payload = () => JSON.stringify({ snapshot: { version: 1, sessionId: target.sessionId, appId: target.appId, generation: target.generation, elements: [element] }, truncated: false });
let deps: LinuxScreenDependencies, requests: ApprovalRequest[], approve: boolean;
beforeEach(() => {
  requests = []; approve = true; ctx.signal = new AbortController().signal;
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: approve }); } });
  deps = { enabled: true, platform: () => "linux", target: () => ({ ...target }), approval: { approvals: gate, approvalRequired: true },
    identity: vi.fn(async () => "fixture-OS-start"), capture: vi.fn(async () => payload()) };
});
it("keeps default-off operation inert without target, identity, approval or process access", async () => {
  delete deps.enabled; deps.target = vi.fn(deps.target);
  await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/disabled/);
  deps.enabled = false; await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/disabled/);
  expect(deps.target).not.toHaveBeenCalled(); expect(deps.identity).not.toHaveBeenCalled(); expect(deps.capture).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  expect(SCREEN_ELEMENTS_CAPABILITY.available).toBe(false); expect(SCENARIO_CAPABILITY.replay).toBe(false);
});
it.each(["win32", "darwin"])("refuses unsupported %s before touching a desktop and accepts ordinary Linux fixture data", async platform => {
  deps.platform = () => platform; await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/Linux/); expect(deps.capture).not.toHaveBeenCalled();
  deps.platform = () => "linux"; expect((await createLinuxScreenAdapter(deps).snapshot(ctx)).snapshot.elements[0]!.value).toBe(element.value.slice(0, 77) + "...");
});
it("requires a fresh one-shot screen_capture approval even at level 5", async () => {
  const result = await createLinuxScreenAdapter(deps).snapshot(ctx);
  expect(requests).toHaveLength(1); expect(requests[0]).toMatchObject({ category: "screen_capture", oneShot: true, askEveryLevel: true });
  expect(result.untrusted).toBe(true); expect(Object.isFrozen(result.snapshot)).toBe(true);
});
it("cannot consume a low reviewer answer after human Deny", async () => {
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert fixture" })); deps.approval.approvals.setRiskReviewer({ enabled: () => true, review });
  approve = false; const adapter = createLinuxScreenAdapter(deps); await expect(adapter.snapshot(ctx)).rejects.toThrow();
  approve = true; await expect(adapter.snapshot(ctx)).rejects.toThrow(); expect(deps.capture).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled(); expect(requests).toHaveLength(1);
  deps.approval.approvals.clearSessionGrants(ctx.sessionId); expect((await adapter.snapshot(ctx)).snapshot.elements).toHaveLength(1);
});
it("refuses changed process identity, owner or cancellation and accepts fresh ordinary data", async () => {
  let calls = 0; deps.identity = async () => ++calls === 1 ? "old-start" : "new-start";
  await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(); expect(deps.capture).not.toHaveBeenCalled();
  deps.identity = async () => "ordinary-start"; deps.target = () => ({ ...target, sessionId: "other" });
  await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  deps.target = () => ({ ...target }); ctx.signal = AbortSignal.abort(); await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  ctx.signal = new AbortController().signal; expect((await createLinuxScreenAdapter(deps).snapshot(ctx)).snapshot.elements).toHaveLength(1);
});
it("masks a full token name and omits sensitive values before truncation", async () => {
  const token = "sk-proj-" + "Aa7b2cD9".repeat(10); const value = JSON.parse(payload());
  value.snapshot.elements = [{ ...element, name: token, value: "plain password", sensitive: true }, { ...element, path: [1], value: "ordinary ".repeat(12) + token }];
  deps.capture = async () => JSON.stringify(value); const result = await createLinuxScreenAdapter(deps).snapshot(ctx);
  expect(JSON.stringify(result)).not.toContain(token); expect(result.snapshot.elements.every(e => e.value === undefined)).toBe(true);
  expect(result.snapshot.elements[0]!.name).toContain("redacted");
});
it("bounds and revalidates the helper envelope and preserves ordinary slash/quote text", async () => {
  deps.capture = async () => payload() + " ".repeat(65537); await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  deps.capture = async () => "x".repeat(65537); await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  deps.capture = async () => JSON.stringify({ ...JSON.parse(payload()), extra: "unreviewed" }); await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow();
  const value = JSON.parse(payload()); value.snapshot.elements[0].name = 'ordinary "C:/cut a/b // 1/2 react/jsx-runtime https://';
  deps.capture = async () => JSON.stringify(value); expect((await createLinuxScreenAdapter(deps).snapshot(ctx)).snapshot.elements[0]!.name).toBe(value.snapshot.elements[0].name);
});

it.each(["keepassxc", "seahorse", "1password"])("refuses known protected executable %s while ordinary names stay allowed", name => {
  expect(linuxScreenExecutableAllowed("/usr/bin/" + name)).toBe(false);
  for (const ordinary of ["editor", "keepassxc-example", "a/b", "//", "1/2", "react/jsx-runtime", "https://"]) expect(linuxScreenExecutableAllowed(ordinary)).toBe(true);
});

it("keeps target key order irrelevant and projects only the closed snapshot owner", async () => {
  let order = false; deps.target = () => { order = !order; return order ? { ...target } : { window: target.window, pid: target.pid, generation: target.generation, appId: target.appId, sessionId: target.sessionId }; };
  const result = await createLinuxScreenAdapter(deps).snapshot(ctx);
  expect(Object.keys(result.snapshot).sort()).toEqual(["appId", "elements", "generation", "sessionId", "version"]);
});

it("revalidates the recorded native GTK/AT-SPI fixture without exposing its inert credential", async () => {
  const recorded = JSON.parse(readFileSync(new URL("./fixtures/linux-atspi-recording.json", import.meta.url), "utf8"));
  deps.capture = async () => JSON.stringify(recorded.payload); vi.stubEnv("OPENAI_API_KEY", "InertAgentCredential9m");
  try { const result = await createLinuxScreenAdapter(deps).snapshot(ctx), text = JSON.stringify(result);
    expect(text).toContain("Ordinary city"); expect(text).toContain("Salva città"); expect(text).not.toContain("InertAgentCredential9m"); expect(text).not.toContain("inert-password-value");
    expect(result.snapshot.elements.find(e => e.role === "password text")).not.toHaveProperty("value");
  } finally { vi.unstubAllEnvs(); }
});

it("keeps credentials and Python/Node startup paths out of the accessibility helper", () => {
  vi.stubEnv("OPENAI_API_KEY", "InertAgentCredential9m"); vi.stubEnv("PYTHONPATH", "/project/untrusted"); vi.stubEnv("NODE_OPTIONS", "untrusted");
  try { const env = linuxScreenEnvironment(); for (const key of ["OPENAI_API_KEY", "PYTHONPATH", "NODE_OPTIONS"]) expect(env).not.toHaveProperty(key); }
  finally { vi.unstubAllEnvs(); }
});

it("keeps the joint scenario capability inert when an explicit screen host exists", () => {
  createLinuxScreenAdapter(deps);
  expect(SCENARIO_CAPABILITY).toEqual({ available: false, record: false, replay: false, store: false, reason: "inert-contract" });
});
it("reports an oversized helper snapshot distinctly from unavailable GI and accepts normal data", async () => {
  deps.capture = async () => { throw Object.assign(Error("inert"), { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }); };
  await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/snapshot too large/i);
  deps.capture = async () => payload() + " ".repeat(65537);
  await expect(createLinuxScreenAdapter(deps).snapshot(ctx)).rejects.toThrow(/snapshot too large/i);
  deps.capture = async () => payload(); expect((await createLinuxScreenAdapter(deps).snapshot(ctx)).snapshot.elements).toHaveLength(1);
});

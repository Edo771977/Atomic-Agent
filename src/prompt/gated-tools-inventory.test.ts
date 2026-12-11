import { expect, it, vi } from "vitest";
import { createToolsDefaults } from "../config/tool-config.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "./tool-descriptors.js";
import { buildStablePrefix } from "./stable-prefix.js";
import { filterToolDescriptorsByConfig, type ToolGateConfig } from "../runtime/filter-disabled-tools.js";
import { buildGrammar, buildGrammarForTools, grammarToolNames } from "../llm/grammar/build-grammar.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { workerToolFilterFor } from "../tools/fusion/worker-tool-policy.js";
import { runtimeLspToolFilter } from "../agent/step/prompt-only-tool-filter.js";
import { toolFilterAdmits } from "../agent/policies/tool-filter.js";
import { buildRunToolFilter } from "../cli/run-tool-filter.js";
import { approvalCategoriesFor, gatedCallRunsUnattended } from "../agent/tool-resource-class.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { requireApproval } from "../approval/dangerous-tool.js";
import { createLinuxScreenAdapter } from "../tools/os/screen/screen-linux-adapter.js";
import { SCENARIO_CAPABILITY } from "../tools/browser/scenario-contract.js";
import { SCREEN_ELEMENTS_CAPABILITY } from "../tools/os/screen/screen-element-contract.js";

// Host-only APIs stay absent. Catalog additions are audited automatically when
// their separate proposal is integrated, without assuming that proposal is on main.
const registered = (name: string) => DEFAULT_TOOL_DESCRIPTORS.some(d => d.name === name);
const appNames = ["app.list", "app.read", "app.create", "app.update", "app.delete"];
const inventory = [
  { label: "#1905 read-only LSP", names: ["os.code.lsp"], registered: true },
  { label: "#1680 Linux AT-SPI", names: ["screen.elements"], registered: false },
  { label: "#1691 scenario replay/store", names: ["scenario.replay", "scenario.save", "scenario.trust"], registered: false },
  { label: "#2047 renderer and app store", names: ["app.render", "app.open", "app.list", "app.read", "app.create", "app.update", "app.delete"], registered: false },
] as const;
const defaults = createToolsDefaults();
const gates: ToolGateConfig = {
  browser: { enabled: true }, web: { search: { enabled: true } }, vision: { enabled: false, providerAvailable: false },
  lsp: defaults.lsp, memory: { profile: { enabled: false }, notes: { enabled: false }, lessons: { enabled: false }, procedures: { enabled: false } },
  tasks: { agentToolsEnabled: false }, email: { available: false }, mcp: { enabled: false }, github: { connected: false },
  fusion: { enabled: false }, image: { available: false }, video: { available: false }, screen: { enabled: false, point: false },
};
const prefix = (descriptors: typeof DEFAULT_TOOL_DESCRIPTORS) => buildStablePrefix({ toolDescriptors: descriptors, skillCatalog: [],
  capabilities: { platform: "linux", arch: "x64", workingDir: "/inert-project", browserChannel: "none", hasClipboard: false, hasWmctrl: false, hasNotifications: false } });

it.each(inventory)("$label: default catalog, sampled grammar and prefix contain no imported entry", async row => {
  expect(defaults.lsp.enabled).toBe(false); expect(defaults.screen.enabled).toBe(false);
  const descriptors = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, gates);
  const grammar = buildGrammarForTools(await buildGrammar(PLAIN_INSTRUCT_PROFILE), descriptors.map(d => d.name));
  const parsedNames = grammarToolNames(grammar); expect(parsedNames).not.toBeNull();
  const names = parsedNames ?? []; const stable = prefix(descriptors);
  for (const name of row.names) {
    expect(descriptors.some(d => d.name === name), name).toBe(false); expect(names, name).not.toContain(name); expect(stable, name).not.toContain(name);
  }
  // Default and an explicit off switch have identical model-visible bytes.
  const explicit = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, Object.assign({ ...gates, lsp: { enabled: false } }, { apps: { enabled: false } }));
  expect(prefix(explicit)).toBe(stable);
  expect(buildGrammarForTools(await buildGrammar(PLAIN_INSTRUCT_PROFILE), explicit.map(d => d.name))).toBe(grammar);
});

it("keeps host-only functions absent and admits only opted-in registered additions", () => {
  const enabled = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, Object.assign({ ...gates }, { apps: { enabled: true } }));
  expect(enabled.slice(-5).map(d => d.name)).toEqual(appNames);
  expect(DEFAULT_TOOL_DESCRIPTORS[0]?.name).toBe("browser.navigate");
  for (const name of appNames) expect(enabled.some(d => d.name === name), name).toBe(true);
  const descriptors = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, { ...gates, lsp: { enabled: true }, screen: { enabled: true, point: true } });
  expect(descriptors.some(d => d.name === "os.code.lsp")).toBe(true);
  for (const row of inventory) for (const name of row.names.filter(n => !registered(n))) expect(descriptors.some(d => d.name === name), name).toBe(false);
  expect(descriptors.some(d => /^(?:app\.|scenario\.|screen\.elements$)/.test(d.name))).toBe(false);
  expect(SCENARIO_CAPABILITY.replay).toBe(false); expect(SCREEN_ELEMENTS_CAPABILITY.available).toBe(false);
});

it("excludes LSP from broad Fusion worker policies and unreviewed runtime turns at dispatch", async () => {
  const worker = workerToolFilterFor(["os.*", "os.code.lsp", "app.*", ...appNames], () => true), runtime = runtimeLspToolFilter(() => true);
  for (const name of appNames.filter(registered)) {
    for (const filter of [worker, runtime]) expect(toolFilterAdmits(name, filter), name).toBe(false);
    const broad = buildRunToolFilter(["app.*"], []), exact = buildRunToolFilter(["app.*", name], []);
    if ("error" in broad || "error" in exact) throw Error("Invalid app fixture");
    expect(broad.filter?.(name)).toBe(false); expect(exact.filter?.(name)).toBe(true);
  }
  const base = await buildGrammar(PLAIN_INSTRUCT_PROFILE);
  for (const filter of [worker, runtime]) {
    expect(filter("os.code.lsp")).toBe(false); expect(toolFilterAdmits("os.code.lsp", filter)).toBe(false);
    const names = grammarToolNames(buildGrammarForTools(base, ["os.code.lsp", "os.fs.read"].filter(filter))); expect(names).not.toBeNull(); expect(names).not.toContain("os.code.lsp");
    expect(filter("os.fs.read")).toBe(true);
  }
  expect(toolFilterAdmits("os.code.lsp", name => name === "os.code.lsp")).toBe(true);
});

it.each(["os.*", "os.code.*"])("headless %s requires the exact LSP name and keeps an ordinary code read", wildcard => {
  const broad = buildRunToolFilter([wildcard], []), exact = buildRunToolFilter([wildcard, "os.code.lsp"], []);
  if ("error" in broad || "error" in exact) throw Error("Inventory fixture names must be supported");
  expect(broad.filter?.("os.code.lsp")).toBe(false); expect(exact.filter?.("os.code.lsp")).toBe(true); expect(broad.filter?.("os.code.search")).toBe(true);
});

it("LSP category stays trust_config, one-shot and human-only after Deny with smart low", async () => {
  expect(approvalCategoriesFor("os.code.lsp")).toEqual(["trust_config"]);
  const requests: string[] = []; let approve = false;
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request.category); gate.resolve({ approvalId: request.approvalId, approved: approve }); } });
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert" })); gate.setRiskReviewer({ enabled: () => true, review });
  const ask = () => requireApproval({ approvals: gate, approvalRequired: true }, { sessionId: "inventory", tool: "os.code.lsp.start", category: "trust_config", reason: "inert startup", preview: "fixed binary" }, new AbortController().signal, true);
  await expect(ask()).rejects.toThrow(); approve = true; await expect(ask()).rejects.toThrow(); expect(requests).toEqual(["trust_config"]); expect(review).not.toHaveBeenCalled();
  gate.clearSessionGrants("inventory"); await ask(); expect(requests).toHaveLength(2);
  for (const level of [1, 2, 3, 4, 5] as const) expect(gatedCallRunsUnattended("os.code.lsp", { level, grantedCategories: ["trust_config"] })).toBe(false);
});

it("Linux adapter uses real screen_capture gate and refuses a repeated Deny before its simulated capture", async () => {
  let approve = false; const requests: unknown[] = [];
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: approve, grant: "category" }); } });
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert" })); gate.setRiskReviewer({ enabled: () => true, review });
  const target = { sessionId: "inventory", appId: "fixture.editor", generation: "1", pid: 12345, window: 0 };
  const capture = vi.fn(async () => JSON.stringify({ snapshot: { version: 1, sessionId: target.sessionId, appId: target.appId, generation: target.generation, elements: [] }, truncated: false }));
  const adapter = createLinuxScreenAdapter({ enabled: true, approval: { approvals: gate, approvalRequired: true }, target: () => target, platform: () => "linux", identity: async () => "fixed", capture });
  const ctx = { sessionId: "inventory", workingDir: "/inert-project", stepIndex: 0, signal: new AbortController().signal };
  await expect(adapter.snapshot(ctx)).rejects.toThrow(); approve = true; await expect(adapter.snapshot(ctx)).rejects.toThrow(); expect(capture).not.toHaveBeenCalled(); expect(review).not.toHaveBeenCalled();
  gate.clearSessionGrants(ctx.sessionId); await adapter.snapshot(ctx); await adapter.snapshot(ctx);
  expect(capture).toHaveBeenCalledTimes(2); expect(requests).toHaveLength(3);
  for (const request of requests) expect(request).toMatchObject({ category: "screen_capture", oneShot: true, askEveryLevel: true });
});

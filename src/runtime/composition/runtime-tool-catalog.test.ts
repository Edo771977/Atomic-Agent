import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { getConfig, resetConfigCache, getSkillWriteProtectionPaths, getStateSecretDirectories, getStateSecretPaths, getTrustConfigPaths } from "../../config/index.js";
import type { CreateAgentRuntimeOptions } from "../runtime-contract.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { ApprovalGate } from "../../approval/approval-gate.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import type { BrowserBackend } from "../../tools/browser/browser-backend.js";
import * as browserTools from "../../tools/browser/index.js";
import * as osTools from "../../tools/os/index.js";
import * as fusionTools from "../../tools/fusion/index.js";
import * as projectTools from "../../tools/fusion/project-tools.js";
import * as verifyTools from "../../tools/verify/index.js";
import * as readScope from "../../tools/read-scope/index.js";
import * as skillTools from "../../tools/skill/index.js";
import { ProfileStore } from "../../memory/profile-store.js";
import { MemoryStore } from "../../memory/memory-store.js";
import { SkillRegistry } from "../../skills/skill-registry.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { LlamaServerClient } from "../../llm/llama-server-client.js";
import { resolveLlmConfig } from "../../llm/provider/index.js";
import { resolveRunMode, type ResolvedRunMode } from "../../llm/run-mode/index.js";
import * as mcp from "../../mcp/index.js";
import type { McpToolMeta, McpSamplingHandler } from "../../mcp/index.js";
import * as composio from "../../composio/index.js";
import { setDynamicResourceClassResolver } from "../../agent/tool-resource-class.js";
import { DailySpendStore } from "../../session/daily-spend.js";
import { makeProviderPolicy, runWithProviderPolicy, runWithProviderRole } from "../../llm/provider-policy.js";
import { createDailySpendBudget } from "../daily-spend-budget.js";
import { DailySpendLimitError } from "../../llm/reliability/spend-limit-error.js";
import { createRuntimeToolRegistry, registerRuntimeCoreTools, connectRuntimeMcpCatalog, mcpGrammarHookFor, registerRuntimeFusionAndReadScope, runtimeKnownSecrets } from "./runtime-tool-catalog.js";
import { ModelProfileManager } from "../../llm/model-profile-manager.js";
import { createApiKeyCommandSource, resetCommandIssuedSecrets } from "../../llm/provider/openai/api-key-command.js";
import { clearProcessSecretsForTests, registerProcessSecret } from "../../error-reporting/process-secrets.js";
import { CostAccumulator } from "../../llm/provider/cost-accumulator.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import { buildGrammar } from "../../llm/grammar/build-grammar.js";
import { appendBatchedTurns } from "../../agent/step/step-commit.js";
import { renderTurnForPrompt } from "../../session/conversation-turn.js";
import { extendCloudContext, renderCloudTurn } from "../../session/cloud-context.js";

const logger = new StructuredLogger({ level: "error", sinks: [] });
const externalOperation = (): never => { throw new Error("Test must not perform external work"); };
const backend: BrowserBackend = {
  ensureReady: async () => externalOperation(), shutdown: async () => {}, snapshot: async () => externalOperation(),
  hasRef: async () => externalOperation(), describeRef: async () => externalOperation(), currentUrl: async () => externalOperation(), navigate: async () => externalOperation(), click: async () => externalOperation(),
  type: async () => externalOperation(), search: async () => externalOperation(), tabs: async () => externalOperation(), scroll: async () => externalOperation(), screenshot: async () => externalOperation(),
};
const grammar = 'root ::= mcp-server-tool\nmcp-server-tool ::= "placeholder"\n';
const disabledServer = { name: "disabled", enabled: false, transport: { kind: "stdio", command: "must-not-start" } } satisfies mcp.McpServerConfig;

function meta(name: string): McpToolMeta {
  return { rawName: name, qualifiedName: `mcp.disabled.${name}`, server: "disabled", description: "Synthetic test tool", inputSchema: { type: "object" }, resourceClass: "pure_read" };
}

describe("runtime tool assembly phases and live MCP catalog", () => {
  let directory: string;
  const managers: mcp.McpManager[] = [];
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "atomic-runtime-catalog-"));
    vi.stubEnv("ATOMIC_AGENT_STATE_DIR", directory); vi.stubEnv("GITHUB_TOKEN", "");
    resetConfigCache();
    vi.spyOn(composio, "resolveComposioServerConfig").mockResolvedValue(undefined);
  });
  afterEach(async () => {
    for (const manager of managers.splice(0)) await manager.shutdown();
    setDynamicResourceClassResolver(null);
    vi.restoreAllMocks(); vi.unstubAllEnvs(); resetConfigCache();
    await rm(directory, { recursive: true, force: true });
  });
  function deps() {
    const config = getConfig();
    const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
    let mode: ResolvedRunMode = resolveRunMode(resolveLlmConfig(config));
    let vision = false;
    const llama = new LlamaServerClient({ baseUrl: "http://unused.invalid" });
    return { input: { config, options: {}, toolRegistry: new ToolRegistry(), logger, dangerous: { approvals, approvalRequired: true }, llama,
      initialGrammar: grammar, visionOnLiveRoute: () => vision, resolveCurrentRunMode: () => mode },
      setFusion: (enabled: boolean) => { mode = { ...mode, effective: enabled ? "fusion" : "local" }; },
      setVision: (enabled: boolean) => { vision = enabled; },
    };
  }
  async function connect(input: Parameters<typeof connectRuntimeMcpCatalog>[0]) {
    const result = await connectRuntimeMcpCatalog(input); managers.push(result.mcpManager); return result;
  }

  it("registers terminal tools first and does not conceal a browser builder rejection", () => {
    const config = getConfig(); config.browser.enabled = true;
    const names: string[] = []; const original = ToolRegistry.prototype.register;
    vi.spyOn(ToolRegistry.prototype, "register").mockImplementation(function(this: ToolRegistry, definition) {
      names.push(definition.name); original.call(this, definition);
    });
    const failure = new Error("browser builder rejected");
    vi.spyOn(browserTools, "buildBrowserTools").mockImplementation(() => { throw failure; });
    expect(() => createRuntimeToolRegistry(config, backend, { approvals: new ApprovalGate({ emit: () => {} }), approvalRequired: true })).toThrow(failure);
    expect(names).toEqual(["finish", "reply"]);
  });

  it("passes security resources unchanged and preserves live request and git policy callbacks", () => {
    const config = getConfig(); config.browser.enabled = false; config.web.search.persistCache = false; config.web.search.provider = "duckduckgo";
    const profileStore = new ProfileStore({ dbFile: join(directory, "profile.sqlite") });
    const notesStore = new MemoryStore({ dbFile: join(directory, "notes.sqlite"), maxEntries: 20 });
    const shellJobs = new osTools.ShellJobRegistry({ jobMaxMs: 1000, maxJobs: 2 });
    try {
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 }); const dangerous = { approvals, approvalRequired: true };
      const registry = createRuntimeToolRegistry(config, backend, dangerous);
      const declaredInputs = new osTools.DeclaredInputsRegistry();
      const requests = new Map<string, string>(); const recent = vi.fn(() => []);
      const registration = vi.spyOn(osTools, "registerOsTools");
      const skillRegistration = vi.spyOn(skillTools, "registerSkillTools");
      registerRuntimeCoreTools({ config, toolRegistry: registry, dangerous, logger, sessionStore: { listRecentWorkingDirs: recent, listSummaryPage: () => [], listChatLines: () => [], searchTranscripts: () => ({ hits: [], pending: 0 }), listSearchableChatLines: () => [], load: () => null },
        resolveOriginalRequest: id => requests.get(id), declaredInputs, shellJobs, skillRegistry: new SkillRegistry({ globalDir: join(directory, "skills"), projectDir: null }), profileStore, notesStore });
      const wired = registration.mock.calls[0]?.[1]; if (!wired) throw new Error("OS tools not registered");
      expect(wired.approvals).toBe(approvals); expect(wired.approvalRequired).toBe(true);
      expect(wired.declaredInputs).toBe(declaredInputs); expect(wired.shellJobs).toBe(shellJobs);
      expect(wired.trustConfigPaths).toEqual(getTrustConfigPaths(config.paths)); expect(wired.stateDir).toBe(config.paths.stateDir);
      // Skill scripts share the shell's passthrough list (ATO-877).
      expect(skillRegistration.mock.calls[0]?.[3]).toBe(config.tools.shell.envPassthrough);
      // Skill history (ATO-580): skill uses reach the usage ledger.
      expect(typeof skillRegistration.mock.calls[0]?.[5]).toBe("function");
      requests.set("session", "new request"); expect(wired.resolveOriginalRequest?.("session")).toBe("new request");
      wired.listRecentSessionDirs(7); expect(recent).toHaveBeenCalledWith(7);
      config.git.remoteSync = false; expect(wired.shellPolicy?.isGitRemoteSyncEnabled()).toBe(false);
      config.git.remoteSync = true; expect(wired.shellPolicy?.isGitRemoteSyncEnabled()).toBe(true);
      expect(registry.list().slice(0, 2).map(tool => tool.name)).toEqual(["finish", "reply"]);
      // Registered once, beside `tool.search`, when the MCP catalog connects.
      expect(registry.has("tool.view")).toBe(false);
      // Computer use is opt-in (`tools.screen.enabled`, default off): no input tool registered.
      expect(config.tools.screen.enabled).toBe(false);
      for (const name of ["os.screen.click", "os.screen.type", "os.screen.key"]) expect(registry.has(name), name).toBe(false);
      // Pointing is on by default (ATO-1018), macOS only: the marks and the screenshot they read.
      expect(config.tools.screen.point).toBe(true);
      for (const name of ["os.screen.point", "os.screen.capture"]) expect(registry.has(name), name).toBe(process.platform === "darwin");
      // No surface named: the web-search error keeps the desktop / .env advice.
      expect(wired.webSearchKeyHelp).toBeUndefined();
    } finally { shellJobs.endAll(); notesStore.close(); profileStore.close(); }
  });

  function verificationRegistry(gate: ApprovalGate) {
    const config = getConfig(); config.browser.enabled = false; config.web.search.persistCache = false;
    const profileStore = new ProfileStore({ dbFile: join(directory, "verify-profile.sqlite") });
    const notesStore = new MemoryStore({ dbFile: join(directory, "verify-notes.sqlite"), maxEntries: 20 });
    const shellJobs = new osTools.ShellJobRegistry({ jobMaxMs: 1000, maxJobs: 2 });
    const dangerous = { approvals: gate, approvalRequired: true };
    const registry = createRuntimeToolRegistry(config, backend, dangerous);
    registerRuntimeCoreTools({ config, toolRegistry: registry, dangerous, logger,
      sessionStore: { listRecentWorkingDirs: () => [], listSummaryPage: () => [], listChatLines: () => [], searchTranscripts: () => ({ hits: [], pending: 0 }), listSearchableChatLines: () => [], load: () => null },
      resolveOriginalRequest: () => undefined, declaredInputs: new osTools.DeclaredInputsRegistry(), shellJobs,
      skillRegistry: new SkillRegistry({ globalDir: join(directory, "skills"), projectDir: null }), profileStore, notesStore });
    return { config, registry, close: () => { shellJobs.endAll(); notesStore.close(); profileStore.close(); } };
  }

  it("keeps configured custom verification credentials private after live config changes", async () => {
    const prompts: import("../../approval/approval-gate.js").ApprovalRequest[] = [];
    const gate: ApprovalGate = new ApprovalGate({ level: 1, emit: req => { prompts.push(req); queueMicrotask(() => gate.resolve({ approvalId: req.approvalId, approved: false })); } });
    const config = getConfig(); config.localModels.apiKey = "InitialCustomCredential126AB";
    const f = verificationRegistry(gate);
    try {
      const current = "RotatedCustomCredential847XY"; config.localModels.apiKey = current;
      await f.registry.get("verify.run").run({ kind: "command", cmd: "node", args: ["safe.js", current] }, { workingDir: directory, sessionId: "verify-sdk", stepIndex: 0, signal: new AbortController().signal }).catch(() => undefined);
      expect(prompts).toEqual([]);
      expect(gate.pendingCount()).toBe(0);
    } finally { f.close(); }
  });

  it.each(["page", "command-cwd"] as const)("threads canonical verification read policy for %s through registration", async kind => {
    const prompts: import("../../approval/approval-gate.js").ApprovalRequest[] = [];
    const gate: ApprovalGate = new ApprovalGate({ level: 1, emit: req => { prompts.push(req); queueMicrotask(() => gate.resolve({ approvalId: req.approvalId, approved: false })); } });
    const f = verificationRegistry(gate);
    try {
      const { dirname, basename } = await import("node:path");
      const spec = kind === "page" ? { kind: "page", path: f.config.paths.userConfigFile } : { kind: "command", cmd: "node", args: [basename(f.config.paths.userConfigFile)], cwd: basename(directory) };
      await f.registry.get("verify.run").run(spec, { workingDir: kind === "page" ? directory : dirname(directory), sessionId: "verify-sdk", stepIndex: 0, signal: new AbortController().signal }).catch(() => undefined);
      expect(prompts.map(p => p.category)).toEqual(["state_secret"]);
    } finally { f.close(); }
  });

  it("keeps embedded verification read policy single when legacy confinement installs", async () => {
    const prompts: string[] = [];
    const gate: ApprovalGate = new ApprovalGate({ level: 1, emit: req => { prompts.push(req.category); queueMicrotask(() => gate.resolve({ approvalId: req.approvalId, approved: req.category === "state_secret" })); } });
    const f = verificationRegistry(gate);
    try {
      const before = f.registry.get("verify.run").run;
      readScope.confineReads(f.registry, { approvals: { approvals: gate, approvalRequired: true }, grantedDirs: () => [], readScope: () => "working-dir", stateSecrets: { stateDir: f.config.paths.stateDir, files: getStateSecretPaths(f.config.paths) } });
      expect(f.registry.get("verify.run").run).toBe(before);
      await f.registry.get("verify.run").run({ kind: "command", cmd: "node", args: [f.config.paths.userConfigFile] }, { workingDir: directory, sessionId: "verify-sdk", stepIndex: 0, signal: new AbortController().signal }).catch(() => undefined);
      expect(prompts).toEqual(["state_secret", "shell"]);
    } finally { f.close(); }
  });

  it("hands the terminal UI's Exa key advice to the OS tools (ATO-345)", () => {
    const config = getConfig(); config.browser.enabled = false; config.web.search.persistCache = false;
    const profileStore = new ProfileStore({ dbFile: join(directory, "profile.sqlite") });
    const notesStore = new MemoryStore({ dbFile: join(directory, "notes.sqlite"), maxEntries: 20 });
    const shellJobs = new osTools.ShellJobRegistry({ jobMaxMs: 1000, maxJobs: 2 });
    try {
      const dangerous = { approvals: new ApprovalGate({ emit: () => {}, level: 5 }), approvalRequired: true };
      const registration = vi.spyOn(osTools, "registerOsTools");
      registerRuntimeCoreTools({ config, toolRegistry: createRuntimeToolRegistry(config, backend, dangerous), dangerous, logger,
        sessionStore: { listRecentWorkingDirs: () => [], listSummaryPage: () => [], listChatLines: () => [], searchTranscripts: () => ({ hits: [], pending: 0 }), listSearchableChatLines: () => [], load: () => null },
        resolveOriginalRequest: () => undefined, declaredInputs: new osTools.DeclaredInputsRegistry(), shellJobs,
        skillRegistry: new SkillRegistry({ globalDir: join(directory, "skills"), projectDir: null }), profileStore, notesStore,
        webSearchKeyHelp: "integrations-hub" });
      expect(registration.mock.calls[0]?.[1].webSearchKeyHelp).toBe("integrations-hub");
    } finally { shellJobs.endAll(); notesStore.close(); profileStore.close(); }
  });

  it("starts configured MCP before reading its catalog and registers meta tools once", async () => {
    const { input } = deps(); input.config.mcp.servers = [disabledServer];
    const phases: string[] = [];
    const start = mcp.McpManager.prototype.start;
    vi.spyOn(mcp.McpManager.prototype, "start").mockImplementation(async function(this: mcp.McpManager) {
      phases.push("start"); await start.call(this); phases.push("started");
    });
    const metas = mcp.McpManager.prototype.listAllToolMeta;
    vi.spyOn(mcp.McpManager.prototype, "listAllToolMeta").mockImplementation(function(this: mcp.McpManager) {
      phases.push("catalog"); return metas.call(this);
    });
    const registration = vi.spyOn(input.toolRegistry, "register");
    const sampling = vi.spyOn(mcp, "createMcpSamplingHandler");
    const owner = await connect(input);
    expect(phases.slice(0, 3)).toEqual(["start", "started", "catalog"]);
    expect(sampling).toHaveBeenCalledWith({ llamaServerClient: input.llama, server: "*", constraintsActive: expect.any(Function) });
    const names = registration.mock.calls.map(([tool]) => tool.name);
    // `tool.search` (ATO-558) and the search-aware `tool.view` are
    // registered once the descriptor list exists.
    expect(names).toEqual(["mcp.resource.list", "mcp.resource.read", "mcp.prompt.list", "mcp.prompt.get", "tool.search", "tool.view"]);
    const refresh = owner.createRefreshMcp(); await refresh(); await refresh();
    expect(registration).toHaveBeenCalledTimes(6);
  });

  it("updates grammar from the immutable baseline after add/remove while an external snapshot stays unchanged", async () => {
    const { input } = deps(); const owner = await connect(input); const snapshot = owner.getGrammar();
    expect(input.toolRegistry.list().map(tool => tool.name)).toEqual(["tool.search", "tool.view"]);
    await owner.mcpManager.addServerLive(disabledServer);
    const list = vi.spyOn(owner.mcpManager, "listAllToolMeta").mockReturnValue([meta("first")]);
    const refresh = owner.createRefreshMcp(); await refresh();
    expect(owner.getGrammar()).toContain("mcp.disabled.first"); expect(snapshot).toBe(grammar);
    expect(owner.effectiveToolDescriptors().some(tool => tool.name === "mcp.disabled.first")).toBe(true);
    list.mockReturnValue([meta("second")]); await refresh();
    expect(owner.getGrammar()).toContain("mcp.disabled.second"); expect(owner.getGrammar()).not.toContain("mcp.disabled.first");
    await owner.mcpManager.removeServerLive("disabled"); list.mockReturnValue([]); await refresh();
    expect(owner.getGrammar()).toBe(grammar);
    expect(owner.effectiveToolDescriptors().some(tool => tool.name.startsWith("mcp."))).toBe(false);
    // `tool.search`, `tool.view` and the four MCP meta tools, which stay.
    expect(input.toolRegistry.list()).toHaveLength(6);
  });

  it("hands every MCP tool-name rule it applies to the profile manager's hook (ATO-1029)", async () => {
    const { input } = deps(); const seen: Array<string | null> = []; const native: boolean[] = [];
    const owner = await connect({ ...input, onMcpToolNameRule: (rule, nativeTools) => { seen.push(rule); native.push(nativeTools); } });
    // No server configured: MCP is off, so not even the native tools.
    expect(seen).toEqual([null]); expect(native).toEqual([false]);
    await owner.mcpManager.addServerLive(disabledServer);
    const list = vi.spyOn(owner.mcpManager, "listAllToolMeta").mockReturnValue([meta("first")]);
    const refresh = owner.createRefreshMcp(); await refresh();
    list.mockReturnValue([]); await refresh();
    expect(seen.slice(-2)).toEqual(['mcp-server-tool ::= "\\"mcp.disabled.first\\""', null]);
    // A server was added live, so the native tools were registered and stay.
    expect(native.slice(-2)).toEqual([true, true]);
  });

  it("bootstrap seam: the profile manager's grammar follows the MCP catalog (ATO-1029)", async () => {
    const { input } = deps();
    const base = await buildGrammar(PLAIN_INSTRUCT_PROFILE);
    const manager = new ModelProfileManager({ llama: input.llama, initialProfile: PLAIN_INSTRUCT_PROFILE, initialGrammar: base, initialModelId: null });
    // Wired exactly as bootstrap.ts wires it.
    const owner = await connect({ ...input, initialGrammar: base, ...mcpGrammarHookFor(manager) });
    expect(manager.getGrammar()).not.toMatch(/^tool-name ::= .*mcp-(native|server)-tool/m);
    await owner.mcpManager.addServerLive(disabledServer);
    vi.spyOn(owner.mcpManager, "listAllToolMeta").mockReturnValue([meta("first")]);
    await owner.createRefreshMcp()();
    expect(manager.getGrammar()).toContain('"\\"mcp.disabled.first\\""');
    expect(manager.getGrammar()).toMatch(/^tool-name ::= .*\| mcp-native-tool \| mcp-server-tool$/m);
    expect(manager.getGrammar()).toBe(owner.getGrammar());
    expect(mcpGrammarHookFor(undefined)).toEqual({});
  });

  it("keeps descriptor array identity while gates hold and changes it only when live fusion or vision flips", async () => {
    const { input, setFusion, setVision } = deps(); input.config.vision.enabled = true;
    const owner = await connect(input); const initial = owner.effectiveToolDescriptors();
    expect(owner.effectiveToolDescriptors()).toBe(initial);
    expect(initial.some(tool => tool.name === "fusion.delegate" || tool.name === "vision.describe")).toBe(false);
    setFusion(true); const fusion = owner.effectiveToolDescriptors(); expect(fusion).not.toBe(initial);
    expect(fusion.some(tool => tool.name === "fusion.delegate")).toBe(true); expect(owner.effectiveToolDescriptors()).toBe(fusion);
    setVision(true); const vision = owner.effectiveToolDescriptors(); expect(vision).not.toBe(fusion);
    expect(vision.some(tool => tool.name === "vision.describe")).toBe(true); expect(owner.effectiveToolDescriptors()).toBe(vision);
    setFusion(false); setVision(false);
    expect(owner.effectiveToolDescriptors().map(tool => tool.name)).toEqual(initial.map(tool => tool.name));
  });

  it("tool search (ATO-558): auto defers non-core tools on a small window, off never, and tool.search loads them", async () => {
    const { input } = deps();
    let window: number | null = 131_072;
    const owner = await connect({ ...input, resolveContextWindow: () => window });
    const wide = owner.effectiveToolDescriptors();
    expect(wide.some(tool => tool.name === "tool.search")).toBe(false);
    expect(owner.effectiveToolDescriptors()).toBe(wide);
    window = 16_384;
    const small = owner.effectiveToolDescriptors();
    expect(small).not.toBe(wide);
    expect(small.find(tool => tool.name === "tool.search")?.tier ?? "frequent").toBe("frequent");
    expect(small.find(tool => tool.name === "os.fs.read")).toBe(wide.find(tool => tool.name === "os.fs.read"));
    const git = small.find(tool => tool.name === "os.git.status");
    if (git) expect(git.tier).toBe("rare");
    expect(owner.effectiveToolDescriptors()).toBe(small);
    const search = input.toolRegistry.get("tool.search");
    const result = await search.run({ query: "git status" }, { workingDir: directory, sessionId: "s", stepIndex: 0, signal: new AbortController().signal });
    expect(result.summary).toContain("os.git.status");
    expect((result.details.toolsLoaded as Array<{ name: string }>).map(t => t.name)).toContain("os.git.status");
    // `os.git.status` is frequent in the static catalog; deferred, `tool.view` loads it by name.
    const view = input.toolRegistry.get("tool.view");
    const viewed = await view.run({ name: "os.git.status" }, { workingDir: directory, sessionId: "s", stepIndex: 0, signal: new AbortController().signal });
    expect((viewed.details.toolLoaded as { name: string }).name).toBe("os.git.status");
    input.config.agent.tools = { search: "off" };
    expect(owner.effectiveToolDescriptors().some(tool => tool.name === "tool.search")).toBe(false);
  });

  it("uses the latest channel handler and retains isolated sampling slot wiring", async () => {
    const { input } = deps(); input.config.mcp.servers = [disabledServer];
    const oldHandler = vi.fn(), nextHandler = vi.fn();
    const options: Pick<CreateAgentRuntimeOptions, "handlers"> = { handlers: { onChannelStatus: oldHandler } };
    let handler: McpSamplingHandler | undefined; const original = mcp.createMcpSamplingHandler;
    vi.spyOn(mcp, "createMcpSamplingHandler").mockImplementation(params => { handler = original(params); return handler; });
    const complete = vi.spyOn(input.llama, "complete").mockResolvedValue({ content: "test", reasoningContent: "", stop: true, truncated: false, cacheHitTokens: 0, slotId: -1, modelId: null, timing: { promptMs: 0, predictedMs: 0, promptTokens: 0, predictedTokens: 0 } });
    const owner = await connect({ ...input, options }); options.handlers = { onChannelStatus: nextHandler };
    vi.spyOn(mcp.McpClient.prototype, "connect").mockRejectedValue(new Error("synthetic connect refusal"));
    await owner.mcpManager.addServerLive({ ...disabledServer, name: "later", enabled: true });
    expect(nextHandler).toHaveBeenLastCalledWith(expect.objectContaining({ channel: "mcp:later", state: "down" }));
    if (!handler) throw new Error("sampling was not wired");
    await handler({ messages: [], maxTokens: 8 }, new AbortController().signal);
    expect(complete.mock.calls[0]?.[0]).toMatchObject({ slotId: -1, cachePrompt: false, maxTokens: 8 });
  });

  it("preserves an unexpected manager-start rejection and does not invent failed-boot rollback", async () => {
    const { input } = deps(); input.config.mcp.servers = [disabledServer];
    const failure = new Error("manager start rejected"); let retained: mcp.McpManager | undefined;
    vi.spyOn(mcp.McpManager.prototype, "start").mockImplementation(async function(this: mcp.McpManager) {
      retained = this; throw failure;
    });
    const shutdown = vi.spyOn(mcp.McpManager.prototype, "shutdown");
    const metaRead = vi.spyOn(mcp.McpManager.prototype, "listAllToolMeta");
    try {
      await expect(connectRuntimeMcpCatalog(input)).rejects.toBe(failure);
      expect(shutdown).not.toHaveBeenCalled(); expect(metaRead).not.toHaveBeenCalled();
      expect(input.toolRegistry.list()).toHaveLength(0);
    } finally { await retained?.shutdown(); }
  });

  it("hands the fusion tool the calling session's preferred worker and team reachability (issue #37)", () => {
    const config = getConfig(); const toolRegistry = new ToolRegistry();
    const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
    const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
    const worker = { providerId: "local", model: "model-w", ref: "local:model-w" };
    registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
      resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
      prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
      currentWorker: () => worker, teamMemberReachable: () => false,
      providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const }, slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
    const wired = builder.mock.calls.at(-1)?.[0];
    // The director is the run mode's (`mode.director`), not a separate read.
    expect(wired).not.toHaveProperty("currentDirector");
    expect(wired?.resolveFusionTeam).toBeTypeOf("function");
    expect(wired?.currentWorker?.()).toBe(worker);
  });

  it("keeps a fusion run's check screenshots under <stateDir>/fusion-runs/<runId>/shots, named by task (issue #40)", async () => {
    const config = getConfig(); const toolRegistry = new ToolRegistry();
    const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
    const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
    const verify = vi.spyOn(verifyTools, "runChecks").mockResolvedValue({ ok: true, results: [] });
    try {
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const }, slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
      const wired = builder.mock.calls.at(-1)![0];
      await wired.runChecks!([{ kind: "page", path: "a.html" }, { kind: "page", path: "b.html" }], {
        workingDir: directory, signal: new AbortController().signal, run: { runId: "fr-shots", sessionId: "s-parent" }, checkTasks: ["t1", undefined],
      });
      const target = verify.mock.calls[0]![1].screenshotTargetFor!;
      const shots = join(config.paths.stateDir, "fusion-runs", "fr-shots", "shots");
      expect(target(0)).toEqual({ dir: shots, prefix: "t1" });
      expect(target(1)).toEqual({ dir: shots, prefix: "run" });
      await wired.runChecks!([{ kind: "page", path: "a.html" }], { workingDir: directory, signal: new AbortController().signal });
      expect(verify.mock.calls[1]![1].screenshotTargetFor).toBeUndefined();
    } finally {
      verify.mockRestore();
      await rm(join(config.paths.stateDir, "fusion-runs", "fr-shots"), { recursive: true, force: true });
    }
  });

  it("hands the fusion tool the registry's dispatch guard for contract checks, as verify.run calls of the delegating session (issue #40)", () => {
    const config = getConfig();
    const seen: Array<{ tool: string; sessionId: string }> = [];
    const toolRegistry = new ToolRegistry({
      dispatchGuard: (tool, args, ctx) => {
        seen.push({ tool, sessionId: ctx.sessionId });
        return args.kind === "page" ? new Error('folder /w is restricted: add "browser"') : null;
      },
    });
    const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
    const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
    registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
      resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
      prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
      providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const }, slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
    const wired = builder.mock.calls.at(-1)?.[0];
    expect(wired?.contractCheckEgress).toBeTypeOf("function");
    const ctx = { sessionId: "s-parent", workingDir: directory, stepIndex: 0, signal: new AbortController().signal };
    expect(wired!.contractCheckEgress!({ kind: "page", path: "index.html" }, ctx)?.message).toContain('add "browser"');
    expect(wired!.contractCheckEgress!({ kind: "command", cmd: "node" }, ctx)).toBeNull();
    expect(wired!.contractCheckEgress!({ type: "research", path: "sources.md", network: true }, ctx)).toBeNull();
    expect(seen).toEqual(["verify.run", "verify.run", "verify.run", "os.http.request"].map(tool => ({ tool, sessionId: "s-parent" })));
  });

  it("wires project.milestone's correctionBudgetLeft to the turn's caps (issue #100 review)", () => {
    const config = getConfig();
    const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
    const builder = vi.spyOn(projectTools, "buildProjectTools");
    const turnBudget = new fusionTools.FusionTurnBudget();
    turnBudget.begin("s-parent");
    turnBudget.addWorkerSpend("s-parent", 2);
    let cap: number | undefined = 1;
    const register = (budget: fusionTools.FusionTurnBudget | undefined) => registerRuntimeFusionAndReadScope({ config, toolRegistry: new ToolRegistry(), approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
      resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
      prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {},
      resolveCurrentRunMode: () => ({ ...resolveRunMode(resolveLlmConfig(config)), ...(cap === undefined ? {} : { turnBudgetUsd: cap }) }),
      providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const }, slotManager: { poolSize: () => 2 }, workingDir: directory, logger,
      ...(budget === undefined ? {} : { turnBudget: budget }) });
    register(turnBudget);
    const left = builder.mock.calls.at(-1)![0].correctionBudgetLeft!;
    // $2 spent on a $1 cap: no round left; a $5 cap, or none, leaves one.
    expect(left("s-parent")).toBe(false);
    cap = 5; expect(left("s-parent")).toBe(true);
    cap = undefined; expect(left("s-parent")).toBe(true);
    cap = 1;
    register(undefined);
    expect(builder.mock.calls.at(-1)![0].correctionBudgetLeft!("s-parent")).toBe(true);
  });

  it("registers fusion after existing tools, then decorates reads with live security callbacks", async () => {
    const config = getConfig(); const toolRegistry = new ToolRegistry();
    toolRegistry.register({ name: "os.fs.read", description: "fixture", readonly: true, run: async () => externalOperation() });
    const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
    const dangerous = { approvals, approvalRequired: true };
    const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool"); const confinement = vi.spyOn(readScope, "confineReads");
    const resolveOriginalRequest = vi.fn(() => "current request");
    const readSessionMetadata = vi.fn(() => ({ fusionWorker: { parentSessionId: "parent", taskId: "task", depth: 2 } }));
    registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous, declaredInputs: new osTools.DeclaredInputsRegistry(),
      readSessionMetadata, resolveOriginalRequest, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
      prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
      providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const }, slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
    const wired = builder.mock.calls[0]?.[0]; const protectedReads = confinement.mock.calls[0]?.[1];
    if (!wired || !protectedReads) throw new Error("late tool phase missing");
    expect(wired.readSessionMetadata).toBe(readSessionMetadata);
    const refused = await toolRegistry.get("fusion.delegate")!.run({ tasks: [] }, {
      sessionId: "ordinary-worker-id", workingDir: directory, stepIndex: 0, signal: new AbortController().signal,
    });
    expect(refused.details.reason).toBe("recursive-delegation");
    expect(readSessionMetadata).toHaveBeenCalledWith("ordinary-worker-id");
    expect(wired.approvals).toBe(approvals); expect(wired.approvalRequired).toBe(true);
    expect(wired.resolveOriginalRequest?.("session")).toBe("current request");
    expect(resolveOriginalRequest).toHaveBeenCalledWith("session");
    expect(wired.workerSupportsSlotAffinity("missing")).toBe(false);
    config.llm = { providers: [{ id: "remote", kind: "openai-compatible", baseUrl: "https://example.test/v1", defaultChatModel: "actual-a" }],
      activeTextProvider: "remote", activeEmbeddingProvider: "remote", toolTransport: "auto" };
    expect(wired.resolveRoutingIdentity?.("remote")).toBeUndefined();
    config.llm.providers[0]!.defaultChatModel = "actual-b";
    expect(wired.resolveRoutingIdentity?.("remote")).toBeUndefined();
    expect(wired.resolveRoutingIdentity?.("missing")).toBeUndefined();
    expect(protectedReads.approvals).toBe(dangerous);
    // The secret-file guard gets the state's own list (ATO-877).
    expect(protectedReads.stateSecrets).toEqual({ stateDir: config.paths.stateDir, files: getStateSecretPaths(config.paths), secretDirectories: getStateSecretDirectories(config.paths.stateDir), skillWritePaths: getSkillWriteProtectionPaths(config.paths), trustDeletePaths: getTrustConfigPaths(config.paths) });
    config.agent.readScope = "unrestricted"; expect(protectedReads.readScope?.()).toBe("unrestricted");
    config.agent.readScope = "working-dir"; expect(protectedReads.readScope?.()).toBe("working-dir");
    expect(toolRegistry.list().map(tool => tool.name)).toEqual(["os.fs.read", "fusion.delegate", "project.brief", "project.plan", "project.milestone", "research.deep", "project.backlog.add", "project.lesson.propose"]);
    // The project tools' taint flag is the gate's outside-content record (issue #39).
    approvals.noteUntrustedContent("tainted", "web");
    const brief = await toolRegistry.get("project.brief")!.run({ what: "x", users: "y", how: "z", successCriteria: ["ok"] }, { sessionId: "tainted", workingDir: directory, stepIndex: 0, signal: new AbortController().signal });
    expect(brief.details.projectUpdate).toMatchObject({ draftedAfterUntrusted: true });
    expect(builder.mock.invocationCallOrder[0]).toBeLessThan(confinement.mock.invocationCallOrder[0] ?? 0);
    expect(wired.runChecks?.supportsInputIntegrity).toBe(true);
    const completed = vi.fn(async () => {});
    const actualCopies: string[] = [];
    const checks = await wired.runChecks!([{ kind: "command", cmd: process.execPath, args: ["-e", "process.exit(0)"], network: true }, { kind: "command", cmd: process.execPath, args: ["-e", "process.exit(0)"], network: true }], {
      workingDir: directory, signal: new AbortController().signal,
      inputIntegrity: { begin: async actualDir => { actualCopies.push(actualDir); return completed; } },
    });
    expect(checks.ok, checks.ok ? undefined : JSON.stringify(checks)).toBe(true); expect(completed).toHaveBeenCalledTimes(2);
    expect(actualCopies).toHaveLength(2); expect(new Set(actualCopies).size).toBe(2);
    expect(actualCopies.every(path => path !== directory)).toBe(true);
  });
});

describe("fusion escalation calls in the session readout (ATO-1388)", () => {
  it("records an escalation or judge call on the session that delegated, and nothing without one", async () => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-usage-"));
    try {
      const config = getConfig(); const toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      const record = vi.fn();
      const usage = { promptTokens: 1_000, completionTokens: 200, totalTokens: 1_200 };
      const provider = { complete: vi.fn(async () => ({ content: "advice", usage, modelId: "big" })) };
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => provider as never }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger, sessionUsage: { record } });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired?.escalationComplete) throw new Error("escalation seam missing");
      const signal = new AbortController().signal;
      await wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal, sessionId: "s-1" });
      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith("s-1", expect.objectContaining({ providerId: "cloud", modelId: "big", usage, local: false }));
      await wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal });
      expect(record).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("fusion escalation and judge calls under a folder's provider constraint (issue #33)", () => {
  it("refuses a provider the folder does not allow before anything is sent, and lets an allowed one through", async () => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-policy-"));
    try {
      const config = getConfig(); const toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      const usage = { promptTokens: 1, completionTokens: 1, totalTokens: 2 };
      const providers = {
        cloud: { id: "cloud", complete: vi.fn(async () => ({ content: "advice", usage, modelId: "big" })) },
        local: { id: "local", complete: vi.fn(async () => ({ content: "advice", usage, modelId: "small" })) },
      };
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: (id: string) => providers[id as keyof typeof providers] as never }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired?.escalationComplete) throw new Error("escalation seam missing");
      const signal = new AbortController().signal;
      const policy = makeProviderPolicy({ key: directory, allowedProviders: ["local"], matchedDir: directory });
      await runWithProviderPolicy(policy, async () => {
        await expect(runWithProviderRole("the fusion judge", () =>
          wired.escalationComplete!({ providerId: "cloud", prompt: "p", maxOutputTokens: 10, signal })))
          .rejects.toThrow(`folder ${directory} is restricted to: local; provider "cloud" may not serve the fusion judge`);
        await wired.escalationComplete!({ providerId: "local", prompt: "p", maxOutputTokens: 10, signal });
      });
      expect(providers.cloud.complete).not.toHaveBeenCalled();
      expect(providers.local.complete).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("a fusion judge call on a team reviewer's own model (issue #37)", () => {
  it("asks the provider's copy for that model, still under the folder's provider constraint", async () => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-variant-"));
    try {
      const config = getConfig(); const toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      const usage = { promptTokens: 1, completionTokens: 1, totalTokens: 2 };
      const base = { id: "cloud", complete: vi.fn(async () => ({ content: "base", usage, modelId: "big" })) };
      const variant = { id: "cloud", complete: vi.fn(async () => ({ content: "variant", usage, modelId: "model-r" })) };
      const modelVariant = vi.fn(async (_id: string, _model: string) => variant as never);
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => base as never, modelVariant }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired?.escalationComplete) throw new Error("escalation seam missing");
      const signal = new AbortController().signal;
      const answer = await wired.escalationComplete({ providerId: "cloud", model: "model-r", prompt: "p", maxOutputTokens: 10, signal });
      expect(answer.content).toBe("variant");
      expect(modelVariant).toHaveBeenCalledWith("cloud", "model-r");
      expect(base.complete).not.toHaveBeenCalled();
      const policy = makeProviderPolicy({ key: directory, allowedProviders: ["local"], matchedDir: directory });
      await runWithProviderPolicy(policy, async () => {
        await expect(runWithProviderRole("the fusion judge", () =>
          wired.escalationComplete!({ providerId: "cloud", model: "model-r", prompt: "p", maxOutputTokens: 10, signal })))
          .rejects.toThrow('provider "cloud" may not serve the fusion judge');
      });
      expect(variant.complete).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("fusion escalation calls in llm.costTracking (ATO-1497)", () => {
  it("adds an escalation's cost to the session and day totals, with or without a delegating session", async () => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-cost-"));
    try {
      const config = getConfig(); const toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      const costAccumulator = new CostAccumulator();
      // A provider-billed cost is a known price whatever the catalogue says.
      const usage = { promptTokens: 1_000, completionTokens: 200, totalTokens: 1_200, costUsd: 0.25 };
      const provider = { complete: vi.fn(async () => ({ content: "advice", usage, modelId: "big" })) };
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => provider as never }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger, sessionUsage: { record: vi.fn() }, costAccumulator });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired?.escalationComplete) throw new Error("escalation seam missing");
      const signal = new AbortController().signal;
      await wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal, sessionId: "s-1" });
      expect(costAccumulator.snapshot()).toEqual(expect.objectContaining({ sessionUsd: 0.25, dayUsd: 0.25, lastModelId: "big" }));
      await wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal });
      expect(costAccumulator.snapshot().sessionUsd).toBeCloseTo(0.5);
    } finally {
      vi.restoreAllMocks();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("fusion escalation calls against the daily spend limit (ATO-649)", () => {
  it("counts an escalation or judge call on today's total once, and refuses it once the limit is reached", async () => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-daily-"));
    try {
      const config = getConfig(); const toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      const store = new DailySpendStore({ path: join(directory, "daily-spend.json") });
      const recordUsageHistory = vi.fn();
      const beginUsageHistory = vi.fn((owner: string | undefined) => (result: unknown, providerId: string) => recordUsageHistory(result, providerId, owner));
      const budget = createDailySpendBudget(store, () => ({ dailyLimitUsd: 0.3 }));
      const enforce = vi.fn((providerId: string) => {
        if (store.today().usd >= 0.3) throw new DailySpendLimitError({ spentUsd: store.today().usd, limitUsd: 0.3, providerId });
      });
      const usage = { promptTokens: 1_000, completionTokens: 200, totalTokens: 1_200, costUsd: 0.25 };
      const provider = { complete: vi.fn(async () => ({ content: "advice", usage, modelId: "big" })) };
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => provider as never }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger, dailySpendLimit: { enforce, budget }, beginUsageHistory });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired?.escalationComplete) throw new Error("escalation seam missing");
      const signal = new AbortController().signal;
      await wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal, sessionId: "s-1" });
      expect(store.today()).toMatchObject({ usd: 0.25, pricedCalls: 1 });
      await wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal });
      expect(store.today().usd).toBeCloseTo(0.5);
      await expect(wired.escalationComplete({ providerId: "cloud", prompt: "p", maxOutputTokens: 100, signal })).rejects.toBeInstanceOf(DailySpendLimitError);
      expect(provider.complete).toHaveBeenCalledTimes(2);
      expect(enforce).toHaveBeenCalledWith("cloud");
      expect(recordUsageHistory).toHaveBeenCalledTimes(2);
      expect(beginUsageHistory.mock.invocationCallOrder[0]).toBeLessThan(provider.complete.mock.invocationCallOrder[0]!);
      expect(recordUsageHistory.mock.calls.map(args => args[2])).toEqual(["s-1", undefined]);
    } finally {
      vi.restoreAllMocks();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("runtimeKnownSecrets (ATO-1077)", () => {
  it.each(["local", "cloud"] as const)("masks a custom provider environment key through runtime composition, the real delegate and the next %s conversation", async mode => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-custom-key-"));
    const stateDirectory = await mkdtemp(join(tmpdir(), "catalog-custom-key-state-"));
    const secret = "SyntheticLabCredential493825ABCD";
    try {
      vi.stubEnv("ATOMIC_AGENT_STATE_DIR", stateDirectory); vi.stubEnv("LAB_BOX", secret); resetConfigCache();
      const config = getConfig(); config.browser.enabled = false; config.agent.batchToolResultCharCap = 2400;
      config.llm = { providers: [{ id: "lab", kind: "openai-compatible", baseUrl: "https://unused.invalid/v1", apiKeyEnvVar: "LAB_BOX", defaultChatModel: "synthetic" }], activeTextProvider: "lab", activeEmbeddingProvider: "lab", toolTransport: "auto" };
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 }); const dangerous = { approvals, approvalRequired: false };
      const registry = createRuntimeToolRegistry(config, backend, dangerous);
      const resolved: ResolvedRunMode = { ...resolveRunMode(resolveLlmConfig(config)), stored: "fusion", effective: "fusion", orchestratorProviderId: "lab", orchestratorModel: "synthetic", workerProviderId: "lab", workerModel: "synthetic", primaryProviderId: "lab", workers: 1, workerMaxSteps: 7, workerTimeoutMs: 60_000, degraded: null };
      registerRuntimeFusionAndReadScope({ config, toolRegistry: registry, approvals, dangerous, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, createEphemeralSession: (meta, dir) => createEmptySessionState({ id: `fusion-worker-${meta.taskId}`, workingDir: dir ?? directory, metadata: { fusionWorker: meta } }),
        runTurn: async (session, _message, options) => {
          const path = join(session.workingDir, "api.json"); await writeFile(path, '{"ready":true}');
          options?.eventHook?.({ type: "llm_event", event: { type: "tool_call_executed", result: { tool: "os.fs.write", status: "ok", summary: "written", details: { path, existed: false, addedLines: 1, removedLines: 0 }, truncated: false }, batchIndex: 0, batchSize: 1 } });
          options?.eventHook?.({ type: "llm_event", event: { type: "assistant_reply", text: `worker text ${secret} ${"padding ".repeat(300)}` } });
          return { session, reason: "reply", stepCount: 1 };
        }, prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolved,
        providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const }, slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
      const result = await registry.invoke("fusion.delegate", { tasks: [{ id: "api", instructions: "write api.json", files: ["api.json"] }] }, { workingDir: directory, sessionId: "custom-key-parent", stepIndex: 0, signal: new AbortController().signal, modelMode: mode });
      expect(result.status, result.summary).toBe("ok");
      const session = appendBatchedTurns({ state: createEmptySessionState({ id: "custom-key-parent", workingDir: directory }), calls: [{ tool: result.tool, args: {} }], results: [result], reasoning: "", terminal: null, modelMode: mode });
      const turn = session.turns[1]!;
      const prompt = mode === "cloud" ? renderCloudTurn(extendCloudContext(undefined, [turn], new Map()).entries[0]!.turn) : renderTurnForPrompt(turn, { inCurrentMacroTurn: true });
      expect(prompt).not.toContain(secret); expect(prompt).not.toContain(secret.slice(0, 12)); expect(prompt).toContain("[redacted:lab-key]");
      expect(result.summary.length).toBeLessThanOrEqual(2400);
      expect(JSON.parse(result.summary.split("\n")[0]!.slice("artifact-evidence: ".length)).outcome.status).toBe("ok");
    } finally { vi.unstubAllEnvs(); resetConfigCache(); await rm(directory, { recursive: true, force: true }); await rm(stateDirectory, { recursive: true, force: true }); }
  });

  it("resolves a provider's custom key environment name without treating unrelated environment values as secrets", () => {
    const config = { llm: { providers: [{ id: "lab", kind: "openai-compatible", apiKeyEnvVar: "LAB_BOX" }], activeTextProvider: "lab", activeEmbeddingProvider: "lab", toolTransport: "auto" } } satisfies Parameters<typeof runtimeKnownSecrets>[0];
    const secrets = runtimeKnownSecrets(config, { LAB_BOX: "SyntheticCustomCredential493825", ATOMIC_AGENT_KEY_LAB: "SyntheticAtomicCredential837251", UNRELATED_BOX: "ordinary public value" });
    expect(secrets).toContainEqual({ label: "lab-key", value: "SyntheticCustomCredential493825" });
    expect(secrets.some(secret => secret.value === "SyntheticAtomicCredential837251")).toBe(true);
    expect(secrets.some(secret => secret.value === "ordinary public value")).toBe(false);
  });

  it("includes explicitly configured search and integration key references with ordinary names", () => {
    const config = { web: { search: { exa: { apiKeyEnv: "LAB_EXA" }, brave: { apiKeyEnv: "LAB_BRAVE" } } }, composio: { apiKeyEnv: "LAB_COMPOSIO" } } as unknown as Parameters<typeof runtimeKnownSecrets>[0];
    expect(runtimeKnownSecrets(config, { LAB_EXA: "SyntheticExa493825", LAB_BRAVE: "SyntheticBrave493825", LAB_COMPOSIO: "SyntheticComposio493825", PUBLIC_VALUE: "public" })).toEqual([
      { label: "exa-key", value: "SyntheticExa493825" }, { label: "brave-key", value: "SyntheticBrave493825" }, { label: "composio-key", value: "SyntheticComposio493825" },
    ]);
  });
  it("lists the env's secret variables and the credentials stored in config", () => {
    const config = {
      llm: {
        activeTextProvider: "or",
        activeEmbeddingProvider: "or",
        providers: [
          { id: "or", kind: "openrouter", apiKey: "Zq9xVv81LmNbTt42", headers: { "X-Title": "atomic", Authorization: "Bearer Hh7Gg6Ff5Ee4" } },
          { id: "local", kind: "llama" },
        ],
      },
      localModels: { apiKey: "Ll3Mm4Nn5Oo6" },
      webhooks: { deploy: { secret: "Ww1Xx2Yy3Zz4" } },
      mcp: {
        servers: [
          { name: "gh", enabled: true, transport: { kind: "stdio", command: "gh-mcp" }, env: { GITHUB_TOKEN: "Gg1Hh2Ii3Jj4", LOG_LEVEL: "debug" } },
          { name: "remote", enabled: true, transport: { kind: "streamable_http", url: "https://mcp.example.com", headers: { "X-Api-Key": "Rr1Ss2Tt3Uu4", Accept: "application/json" } } },
        ],
      },
    } as unknown as Parameters<typeof runtimeKnownSecrets>[0];
    expect(runtimeKnownSecrets(config, { GROQ_API_KEY: "gsk1234567890", PATH: "/bin" })).toEqual([
      { label: "GROQ_API_KEY", value: "gsk1234567890" },
      { label: "or-key", value: "Zq9xVv81LmNbTt42" },
      { label: "or-header", value: "Bearer Hh7Gg6Ff5Ee4" },
      { label: "or-header", value: "Hh7Gg6Ff5Ee4" },
      { label: "local-models-key", value: "Ll3Mm4Nn5Oo6" },
      { label: "webhook-deploy-secret", value: "Ww1Xx2Yy3Zz4" },
      { label: "mcp-gh-GITHUB_TOKEN", value: "Gg1Hh2Ii3Jj4" },
      { label: "mcp-remote-header", value: "Rr1Ss2Tt3Uu4" },
    ]);
  });

  it("lists the values behind a provider's extra key env vars too (ATO-471)", () => {
    const config = {
      llm: {
        activeTextProvider: "groq",
        activeEmbeddingProvider: "groq",
        providers: [
          {
            id: "groq",
            kind: "openai-compatible",
            apiKey: "Aa1Bb2Cc3Dd4",
            extraApiKeyEnvVars: ["XK_ONE", "XK_TWO", "XK_UNSET"],
          },
        ],
      },
    } as unknown as Parameters<typeof runtimeKnownSecrets>[0];
    const env = { XK_ONE: "Ee5Ff6Gg7Hh8", XK_TWO: "Ii9Jj0Kk1Ll2" };
    const groq = runtimeKnownSecrets(config, env).filter((s) => s.label === "groq-key");
    expect(groq).toEqual([
      { label: "groq-key", value: "Aa1Bb2Cc3Dd4" },
      { label: "groq-key", value: "Ee5Ff6Gg7Hh8" },
      { label: "groq-key", value: "Ii9Jj0Kk1Ll2" },
    ]);
  });

  it("masks the token a provider key command printed (Vertex AI, ATO-468)", async () => {
    const source = createApiKeyCommandSource(["gcloud", "auth", "print-access-token"], {
      label: "google-vertex",
      run: async () => "ya29.Kk1Ll2Mm3Nn4\n",
    });
    await source.get();
    try {
      expect(runtimeKnownSecrets({}, {})).toEqual([
        { label: "google-vertex-key-command", value: "ya29.Kk1Ll2Mm3Nn4" },
      ]);
    } finally {
      resetCommandIssuedSecrets();
    }
  });

  it("masks the key serve runs with, which no env variable carries (ATO-1705)", () => {
    registerProcessSecret("serve-api-key", "9f3c2a7e5b1d8c4a6e0f2b9d7c5a3e1f");
    try {
      expect(runtimeKnownSecrets({}, {})).toEqual([
        { label: "serve-api-key", value: "9f3c2a7e5b1d8c4a6e0f2b9d7c5a3e1f", exact: true },
      ]);
    } finally {
      clearProcessSecretsForTests();
    }
  });
});

describe("fusion escalation pricing from the models.dev snapshot", () => {
  it("prices a snapshot-only model for estimates but gives it no admission pricing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "catalog-snapshot-"));
    try {
      const config = getConfig(); const toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      config.llm = { providers: [{ id: "deepseek", kind: "openai-compatible", baseUrl: "https://api.deepseek.com", defaultChatModel: "deepseek-v4-pro" },
        { id: "anthropic", kind: "openai-compatible", baseUrl: "https://api.anthropic.com", defaultChatModel: "claude-haiku-4-5" }],
        activeTextProvider: "deepseek", activeEmbeddingProvider: "deepseek", toolTransport: "auto" };
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => undefined }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired) throw new Error("fusion seam missing");
      expect(wired.resolveWorkerPricing?.("deepseek", "deepseek-v4-pro")).toMatchObject({ input: 0.66, output: 1.98 });
      expect(wired.resolveWorkerAdmissionPricing?.("deepseek", "deepseek-v4-pro")).toBeUndefined();
      // A model in Anthropic's official price table is verified on the first-party host (issue #29).
      expect(wired.resolveWorkerAdmissionPricing?.("anthropic", "claude-haiku-4-5")).toMatchObject({ input: 1, output: 5 });
      config.llm.providers[0]!.userModels = [{ id: "deepseek-v4-pro", kind: "chat", pricing: { input: 2, output: 6 } }] as never;
      expect(wired.resolveWorkerAdmissionPricing?.("deepseek", "deepseek-v4-pro")).toMatchObject({ input: 2, output: 6 });
    } finally {
      vi.restoreAllMocks();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("fusion escalation budget notice ownership", () => {
  it.each(["soft", "meter", "clamp"] as const)("observes %s advice on the parent and suppresses repeated/late notices", async reason => {
    const { RequestBudgetNotices } = await import("../request-budget-notices.js");
    const directory = await mkdtemp(join(tmpdir(), "catalog-budget-notice-"));
    try {
      const config = getConfig(), toolRegistry = new ToolRegistry();
      const approvals = new ApprovalGate({ emit: () => {}, level: 5 });
      const builder = vi.spyOn(fusionTools, "buildFusionDelegateTool");
      const events: Array<{ owner: string; reason?: string }> = [];
      const notices = new RequestBudgetNotices((owner, event) => { if (event.type === "budget_notice") events.push({ owner, reason: event.reason }); });
      const close = notices.begin("parent");
      const finish = vi.fn();
      const scope: import("../request-budget.js").RequestBudgetScope = {
        softBound: false, finish, onResponse: () => {},
        beforeSend: () => { scope.hint = `fixture ${reason}`; scope.hintReason = reason; },
      };
      const observeScope = vi.fn((id: string, request: import("../../llm/provider/completion-types.js").CompletionRequest) => notices.observeScope(id, request, scope));
      const provider = { complete: vi.fn(async (request: import("../../llm/provider/completion-types.js").CompletionRequest) => {
        request.requestBudget?.beforeSend({}); request.requestBudget?.beforeSend({});
        return { content: "fixture", modelId: "fixture" };
      }) };
      registerRuntimeFusionAndReadScope({ config, toolRegistry, approvals, dangerous: { approvals, approvalRequired: false }, declaredInputs: new osTools.DeclaredInputsRegistry(),
        resolveOriginalRequest: () => undefined, runTurn: async () => externalOperation(), createEphemeralSession: () => createEmptySessionState({ id: "worker", workingDir: directory }),
        prepareLocalLink: async () => {}, emitAgentLoopEventFor: () => {}, resolveCurrentRunMode: () => resolveRunMode(resolveLlmConfig(config)),
        providerRegistry: { getProvider: () => provider as never }, llama: { measuredTokensPerSecond: () => null, fetchSlots: async () => ({ slots: [] }), probeHealth: async () => "answered" as const },
        slotManager: { poolSize: () => 2 }, workingDir: directory, logger, dailySpendLimit: { enforce: () => {}, budget: undefined, observeScope } });
      const wired = builder.mock.calls.at(-1)?.[0];
      if (!wired?.escalationComplete) throw new Error("escalation seam missing");
      const request = { providerId: "cloud", prompt: "fixture", maxOutputTokens: 100, signal: new AbortController().signal, sessionId: "parent" };
      await wired.escalationComplete(request); await wired.escalationComplete(request);
      expect(observeScope).toHaveBeenCalledWith("cloud", expect.objectContaining({ sessionId: "parent" }), undefined);
      expect(events).toEqual([{ owner: "parent", reason }]); expect(finish).toHaveBeenCalledTimes(2);
      close(); scope.beforeSend({}); expect(events).toHaveLength(1);
    } finally { vi.restoreAllMocks(); await rm(directory, { recursive: true, force: true }); }
  });
});

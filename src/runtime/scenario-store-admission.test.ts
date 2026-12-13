/** Simulated: real runtime read admission; store IO replaced by a fixture. */
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { resolve, join } from "node:path";
import * as configs from "../config/index.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { createRuntimeScenarioConsumer } from "./composition/runtime-tool-catalog.js";
const capture = vi.hoisted(() => ({ deps: undefined as any }));
vi.mock("../tools/browser/scenario-store.js", () => ({ createScenarioStore: (deps: any) => { capture.deps = deps; return { list: async (ctx: any) => { if (await deps.checkRead("scenario.store", { path: join(deps.stateDir(), "scenarios", "store.json") }, ctx, "os.fs.read")) throw Error("refused"); return []; } }; } }));
let config: configs.AtomicAgentConfig, gate: ApprovalGate, requests: any[], consumer: ReturnType<typeof createRuntimeScenarioConsumer>;
const ctx = { sessionId: "ordinary", workingDir: resolve("fixture-project"), signal: new AbortController().signal, stepIndex: 0 };
beforeEach(() => {
 config = { ...structuredClone(configs.USER_CONFIG_DEFAULTS), paths: { stateDir: resolve("fixture-state"), userConfigFile: resolve("fixture-state/config.json"), localModelsDataDir: resolve("fixture-state/models"), globalSkillsDir: resolve("fixture-state/skills") } } as unknown as configs.AtomicAgentConfig;
 config.browser.scenarios!.enabled = true; config.agent.readScope = "working-dir";
 requests = []; gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
 vi.spyOn(configs, "getConfig").mockReturnValue(config);
 consumer = createRuntimeScenarioConsumer(config, {} as never, { approvals: gate, approvalRequired: true }, { onDispatch: vi.fn(), dispatchGuard: () => null });
});
afterEach(() => vi.restoreAllMocks());
it("lists the exact agent store at default scope without an outside-read question", async () => {
 expect((await consumer.execute("list", ctx, { present: vi.fn(), requestParameter: async () => null })).ok).toBe(true); expect(requests).toEqual([]);
});
it("keeps every other state path under normal scope admission", async () => {
 await consumer.execute("list", ctx, { present: vi.fn(), requestParameter: async () => null }); requests.length = 0;
 expect(await capture.deps.checkRead("scenario.store", { path: join(config.paths.stateDir, "ordinary.json") }, ctx, "os.fs.read")).not.toBeNull();
 expect(requests.map(r => r.category)).toEqual(["fs_read_outside"]);
});
it("never exempts a state secret from its live decision", async () => {
 await consumer.execute("list", ctx, { present: vi.fn(), requestParameter: async () => null }); requests.length = 0;
 const path = configs.getStateSecretPaths(config.paths)[0]!;
 await expect(capture.deps.checkRead("scenario.store", { path }, ctx, "os.fs.read")).rejects.toThrow();
 expect(requests.map(r => r.category)).toContain("state_secret");
});

it("admits only the physical archive when the state directory has a canonical alias", async () => {
 const scope = await import("../tools/read-scope/index.js"), realState = resolve("fixture-physical-state");
 const original = scope.canonical; vi.spyOn(scope, "canonical").mockImplementation(path => path === config.paths.stateDir ? realState : original(path));
 await consumer.execute("list", ctx, { present: vi.fn(), requestParameter: async () => null }); requests.length = 0;
 expect(await capture.deps.checkRead("scenario.store", { path: join(realState, "scenarios", "store.json") }, ctx, "os.fs.read")).toBeNull(); expect(requests).toEqual([]);
});

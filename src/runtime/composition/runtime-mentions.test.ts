import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { projectContinueMessage } from "../../session/project-continue.js";
import { fixtureProjectGateView } from "../../session/project-gate-view-fixtures.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { ToolOutputSpill } from "../../tools/tool-output-spill.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { existsSync, realpathSync, symlinkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntimeMentionInput, runtimeMentionPalette } from "./runtime-mentions.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { createFusionWorkerSession } from "../../session/fusion-worker-session.js";
import type { AtomicAgentConfig } from "../../config/index.js";

let root: string, state: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "runtime-mentions-")); state = join(root, "state"); mkdirSync(state); writeFileSync(join(root, "a.txt"), "HOST_READ_SENTINEL"); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
function fixture() {
  const registry = { invoke: vi.fn(), observeDispatch: vi.fn(), dispatchRefusal: vi.fn((): Error | null => null) };
  const approvals = { ruleDecisionFor: vi.fn((): "deny" | "ask" | null => null), noteUntrustedContent: vi.fn() };
  const readConfig = () => ({ paths: { stateDir: state, userConfigFile: join(state, "config.json"), localModelsDataDir: join(state, "models") } } as AtomicAgentConfig);
  return { registry, approvals, readConfig, prepare: createRuntimeMentionInput({ registry, approvals, readConfig }) };
}
it("observes policy reads before projection and marks the owning chat", async () => {
  const f = fixture(), session = createEmptySessionState({ id: "host-mention", workingDir: root });
  const result = await f.prepare(session, { userMessage: "@a.txt", signal: new AbortController().signal });
  expect(result).toContain("HOST_READ_SENTINEL");
  expect(f.registry.observeDispatch).toHaveBeenCalledWith("os.fs.read", { path: join(root, "a.txt") }, expect.objectContaining({ sessionId: session.id }));
  expect(f.approvals.noteUntrustedContent).toHaveBeenCalledWith(session.id, "a user-mentioned source");
});
it.each(["deny", "ask"] as const)("keeps a saved %s ahead of local mention reads", async rule => {
  const f = fixture(); f.approvals.ruleDecisionFor.mockReturnValue(rule);
  const result = await f.prepare(createEmptySessionState({ id: "host-test", workingDir: root }), { userMessage: "@a.txt", signal: new AbortController().signal });
  expect(result).not.toContain("HOST_READ_SENTINEL");
});
it("keeps policy refusals and tool filters ahead of all source content", async () => {
  const f = fixture(); f.registry.dispatchRefusal.mockReturnValue(Error("policy-deny"));
  const session = createEmptySessionState({ id: "host-test", workingDir: root });
  expect(await f.prepare(session, { userMessage: "@a.txt", signal: new AbortController().signal })).not.toContain("HOST_READ_SENTINEL");
  expect(await f.prepare(session, { userMessage: "@diff", signal: new AbortController().signal, toolFilter: () => false })).not.toContain("HOST_READ_SENTINEL");
  expect(f.registry.invoke).not.toHaveBeenCalled();
});
it("does not expand a worker brief or an unstamped reserved worker id", async () => {
  const f = fixture();
  for (const session of [createFusionWorkerSession({ workingDir: root, meta: { parentSessionId: "p", taskId: "t" } }),
    createEmptySessionState({ id: "s-w-fixture", workingDir: root })]) {
    expect(await f.prepare(session, { userMessage: "@a.txt", signal: new AbortController().signal })).toBe("@a.txt");
  }
  expect(f.registry.observeDispatch).not.toHaveBeenCalled();
});
it("TUI palette and runtime expansion use the same newly created protected directories", async () => {
  const f = fixture(); const auth = join(state, "auth"); mkdirSync(auth); writeFileSync(join(auth, "key"), "AUTH_SENTINEL");
  expect(await runtimeMentionPalette(root, f.readConfig)).not.toContain(join("state", "auth", "key"));
  const result = await f.prepare(createEmptySessionState({ id: "host-test", workingDir: root }), { userMessage: "@state/auth/key", signal: new AbortController().signal });
  expect(result).not.toContain("AUTH_SENTINEL");
});

it("does not interpret runtime-authored goal and scheduler input", async () => {
  const f = fixture();
  const session = createEmptySessionState({ id: "automatic", workingDir: root });
  const result = await f.prepare(session, { userMessage: "@diff", userMessageOrigin: "runtime", signal: new AbortController().signal });
  expect(f.registry.invoke).not.toHaveBeenCalled();
  expect(result).toBe("@diff");
});
it("supplies incognito to the registry before a diff can spill", async () => {
  const f = fixture();
  const session = createEmptySessionState({ id: "private", workingDir: root });
  const privateSession = { ...session, incognito: { since: 1, owner: "fixture" } };
  const baseDir = join(root, "spill");
  const registry = new ToolRegistry({ outputSpill: new ToolOutputSpill({ baseDir }) });
  registry.register({ name: "os.git.diff", description: "fixture", readonly: true,
    run: async () => compressToolResult({ tool: "os.git.diff", status: "ok", output: "line\\n".repeat(20000) }) });
  const prepare = createRuntimeMentionInput({ ...f, registry });
  const input = { userMessage: "@diff", signal: new AbortController().signal };
  await prepare(privateSession, input);
  expect(existsSync(baseDir)).toBe(false);
  await prepare(session, input);
  expect(existsSync(baseDir)).toBe(true);
});

it("checks canonical policy targets even when the working directory is an alias", async () => {
  const alias = join(root, "alias");
  symlinkSync(state, alias, process.platform === "win32" ? "junction" : "dir");
  writeFileSync(join(state, "note"), "ALIAS_POLICY_CONTENT");
  const f = fixture();
  f.registry.dispatchRefusal.mockImplementation((...args: unknown[]) =>
    (args[1] as { path: string }).path === realpathSync.native(join(state, "note")) ? Error("protected") : null);
  const session = createEmptySessionState({ id: "aliased", workingDir: alias });
  const reply = await f.prepare(session, { userMessage: "@note", signal: new AbortController().signal });
  expect(reply).not.toContain("ALIAS_POLICY_CONTENT");
});

it("a text-only client forwarding a project continuation never reads or dispatches mentions", async () => {
  const view = fixtureProjectGateView({ kind: "none" }, { expectation: { kind: "run_milestone", id: "m1" } });
  const message = projectContinueMessage({ ...view,
    milestones: view.milestones.map(item => ({ ...item, title: "Review @diff and @a.txt for team@example.org" })),
  }, { gate: { kind: "plan" }, verdict: "approve", version: 3 });
  const f = fixture();
  expect(message).toContain("team@example.org");
  await f.prepare(createEmptySessionState({ id: "project", workingDir: root }), {
    userMessage: message!, signal: new AbortController().signal,
  });
  expect(f.registry.invoke).not.toHaveBeenCalled();
  expect(f.registry.observeDispatch).not.toHaveBeenCalled();
});

it("refuses a policy deny on the written alias when the real path is permitted", async () => {
  const alias = join(root, "alias");
  symlinkSync(state, alias, process.platform === "win32" ? "junction" : "dir");
  writeFileSync(join(state, "note"), "ALIAS_ONLY_CONTENT");
  const f = fixture();
  f.approvals.ruleDecisionFor.mockImplementation((...args: unknown[]) =>
    (args[0] as { targetPaths: string[] }).targetPaths.includes(join(alias, "note")) ? "deny" : null);
  const reply = await f.prepare(createEmptySessionState({ id: "alias-policy", workingDir: alias }),
    { userMessage: "@note", signal: new AbortController().signal });
  expect(reply).not.toContain("ALIAS_ONLY_CONTENT");
});

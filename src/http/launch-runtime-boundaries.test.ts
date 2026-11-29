import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { hashHttpToken } from "./http-token-store.js";
import { startTestHarness, type Harness } from "./test-harness.js";
import { installPolicy } from "../policy/policy-active.js";
import { refuseApproval } from "../cli/serve-refuse-approvals.js";
import { maskSecrets, maskSecretsDeep } from "../error-reporting/secret-detector.js";
import * as scratchPaths from "../tools/read-scope/scratch-paths.js";
vi.mock("../local-llm/core/core-process-identity.js", () => ({ readCoreProcessIdentityAsync: async () => ({ pidStartTimeMs: 1234 }) }));

const token = "atag_" + "B".repeat(43);
const binding = { pid: process.pid, pidStartTimeMs: 1234, serverPid: process.pid };
let h: Harness | undefined;
const dirs: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); await h?.cleanup(); h = undefined; installPolicy(null); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

async function fixture(tool?: { tool: string; args: object }, egress = false) {
  let invoked = false;
  const events: unknown[] = [];
  h = await startTestHarness({ apiKey: "owner-fixture", approvalLevel: 1,
    namedTokens: () => [{ name: "launch-runtime", role: "member", sha256: hashHttpToken(token, binding), createdAt: "", launch: binding }],
    ...(egress ? { constraints: { "<cwd>": { allowedProviders: ["local-llama"], allowedEgress: [] } } } : {}),
    onAgentEvent: event => events.push(event),
    onApprovalRequest: request => { if (h) refuseApproval(h.runtime.approvals, request); },
    ...(tool ? { llamaComplete: async () => ({ content: JSON.stringify(!invoked ? (invoked = true, tool) : { tool: "reply", args: { text: "fixture done" } }), reasoningContent: "", stop: true, truncated: false, timing: { promptMs: 0, predictedMs: 0, promptTokens: 5, predictedTokens: 3 }, cacheHitTokens: 0, slotId: 0, modelId: null }) } : {}),
  });
  const invoke = vi.spyOn(h.runtime.toolRegistry, "invoke");
  const chat = async (extra: object = {}, text = "Perform the fixture check") => {
    const response = await fetch(h!.baseUrl + "/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: text }], ...extra }) });
    return { status: response.status, body: await response.json() as { session_id: string } };
  };
  const results = async () => JSON.stringify({ events, results: await Promise.all(invoke.mock.results.map(async r => { try { return await r.value; } catch (error) { return String(error); } })) });
  return { h, invoke, chat, results };
}

it("a launch HTTP request still enforces B1 before a server shell tool executes", async () => {
  const f = await fixture({ tool: "os.shell.run", args: { cmd: "node --version" } });
  installPolicy({ sources: [], mcpAllowlists: [], rules: [{ action: "shell", resource: "*", effect: "deny", source: "system", index: 0 }] });
  expect((await f.chat()).status).toBe(200);
  expect(f.invoke.mock.calls.some(([name]) => name === "os.shell.run")).toBe(false);
  expect(await f.results()).toMatch(/policy|denied/i);
});
it("a launch HTTP request keeps the server's egress restriction", async () => {
  const f = await fixture({ tool: "os.web.fetch", args: { url: "https://example.com/" } }, true);
  expect((await f.chat()).status).toBe(200);
  expect(f.invoke.mock.calls.some(([name]) => name === "os.web.fetch")).toBe(false);
  expect(await f.results()).toMatch(/egress|blocked|not allowed/i);
});
it("a launch HTTP request cannot read outside its server read scope without consent", async () => {
  // Isolate this fixture's scratch root: checkout and OS temp locations must not
  // grant consent to the private sibling file being tested.
  const dir = mkdtempSync(join(tmpdir(), "launch-outside-")); dirs.push(dir);
  vi.spyOn(scratchPaths, "scratchDirs").mockReturnValue([join(dir, "scratch")]);
  const file = join(dir, "private.txt"); writeFileSync(file, "outside-sentinel");
  expect(scratchPaths.isUnderAny(file, scratchPaths.scratchDirs())).toBe(false);
  const f = await fixture({ tool: "os.fs.read", args: { path: file } });
  expect((await f.chat()).status).toBe(200);
  expect(f.invoke).toHaveBeenCalledWith("os.fs.read", expect.anything(), expect.anything());
  const result = await f.results(); expect(result).toMatch(/refused|approval|scope|denied/i); expect(result).not.toContain("outside-sentinel");
});
it("a launch HTTP request cannot replace the person's named input file", async () => {
  const f = await fixture({ tool: "os.fs.write", args: { path: "sales.csv", content: "replacement", overwrite: true } });
  const file = join(f.h.workingDir, "sales.csv"); writeFileSync(file, "original-input");
  expect((await f.chat({}, "Analyze sales.csv and report the totals")).status).toBe(200);
  expect(f.invoke).toHaveBeenCalledWith("os.fs.write", expect.anything(), expect.anything());
  expect(readFileSync(file, "utf8")).toBe("original-input"); expect(await f.results()).toMatch(/input|replace|refus/i);
});
it("launch tokens cannot enter the owner's incognito chat and preserve private chat cleanup", async () => {
  const f = await fixture(); const privateChat = f.h.runtime.createSession({ incognito: true });
  expect((await f.chat({ session_id: privateChat.id })).status).toBe(404);
  expect((await f.chat({ incognito: true })).status).toBe(403);
  expect(f.h.runtime.sessionStore.load(privateChat.id)?.incognito).toBeDefined();
});
it("launch token shapes are masked in log/error text and nested trace payloads", () => {
  expect(maskSecrets(`failed: ${token}`)).not.toContain(token);
  expect(JSON.stringify(maskSecretsDeep({ error: token, trace: [{ token }] }))).not.toContain(token);
});

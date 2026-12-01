import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/index.js";
import { createEmptySessionState, withNewSessionBirth } from "../../session/session-state.js";
import { mergePolicySources } from "../../policy/policy-loader.js";
import { parsePolicyFile } from "../../policy/policy-schema.js";
import { policyRuleMatch } from "../../policy/policy-enforce.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { ApprovalBridge } from "./approval-bridge.js";
import { captureTelegramGrantContext } from "./approval-grant-context.js";

beforeEach(() => vi.stubGlobal("fetch", () => { throw new Error("fixture forbids network"); }));
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const requests: ApprovalRequest[] = [], sent: unknown[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => requests.push(request) });
  const sessions = new Map(["parent", "fork", "worker"].map(id => [id, withNewSessionBirth(createEmptySessionState({ id, workingDir: process.cwd() }))]));
  const bridge = new ApprovalBridge({ approvals: gate, ownerUserId: 42, logger: new StructuredLogger({ level: "error", sinks: [] }), schedule: () => () => undefined,
    api: { sendMessage: async (_id, _text, options) => { sent.push(options); return { message_id: sent.length }; } },
    captureGrantContext: request => captureTelegramGrantContext({ approvals: gate, loadSession: id => sessions.get(id) ?? null, allowed: () => true, routed: () => true }, request),
  });
  const params = { sessionId: "parent", tool: "os.shell.run", category: "shell" as const, commandShape: "git", reason: "inert fixture", preview: "git status" };
  const click = async (request: ApprovalRequest, kind: string) => bridge.handleCallback({ id: "callback", from: { id: 42 },
    message: { chat: { id: 42 }, message_id: sent.length }, data: `appr:${request.approvalId}:${kind}` });
  const open = async (over: Partial<ApprovalRequest> = {}) => {
    const decision = gate.request({ ...params, ...over }); const request = requests.at(-1)!; await bridge.dispatch(request, 42); return { request, decision };
  };
  return { gate, bridge, requests, sent, params, click, open };
}

it.each(["trust_config", "state_secret", "shell_dangerous", "fusion_fanout", "browser_secret"] as const)("never offers or accepts session grants for %s", async category => {
  const h = fixture(); const { request, decision } = await h.open({ category });
  expect(JSON.stringify(h.sent)).not.toMatch(/appr:[^" ]+:[sa]/);
  await h.click(request, "s"); await h.click(request, "a"); expect(h.gate.isPending(request.approvalId)).toBe(true);
  await h.click(request, "y"); expect((await decision).approved).toBe(true);
  expect(h.gate.sessionGrants("parent")).toEqual({ categories: [], shapes: [] });
});

it("keeps one-shot URL/data consent one-shot even on a grantable category", async () => {
  const h = fixture(); const { request, decision } = await h.open({ oneShot: true });
  expect(JSON.stringify(h.sent)).not.toMatch(/appr:[^" ]+:[sa]/);
  await h.click(request, "s"); expect(h.gate.isPending(request.approvalId)).toBe(true);
  await h.click(request, "y"); await decision; expect(h.gate.sessionGrants("parent").categories).toEqual([]);
});

it.each(["https://a.example", "MCP tool github/create_issue"])("keeps a category grant scoped to its exact grantKey %s", async grantKey => {
  const h = fixture(); const over = { tool: "os.http.request", category: "http_write" as const, grantKey };
  const first = await h.open(over); await h.click(first.request, "s"); await first.decision;
  const same = await h.gate.request({ ...h.params, ...over }); expect(same.approved).toBe(true); expect(h.requests).toHaveLength(1);
  const other = h.gate.request({ ...h.params, ...over, grantKey: grantKey + "/other" });
  expect(h.requests).toHaveLength(2); h.gate.resolve({ approvalId: h.requests.at(-1)!.approvalId, approved: false });
  expect((await other).approved).toBe(false);
});

it("keeps B1 hard deny above a Telegram category grant", async () => {
  const h = fixture(); const first = await h.open(); await h.click(first.request, "s"); await first.decision;
  const policy = mergePolicySources([{ status: { kind: "system", location: "synthetic", state: "loaded" }, file: parsePolicyFile({
    rules: [{ action: "shell", resource: "git push*", effect: "deny" }],
  }) }]);
  h.gate.setOrgPolicy(request => policyRuleMatch(policy, request));
  expect((await h.gate.request({ ...h.params, commandArgv: ["git", "push"], commandSegments: [["git", "push"]], preview: "git push" })).approved).toBe(false);
  expect(h.requests).toHaveLength(1);
});

it("does not give a fork or a refused worker the parent's grant", async () => {
  const h = fixture(); const first = await h.open(); await h.click(first.request, "s"); await first.decision;
  const fork = h.gate.request({ ...h.params, sessionId: "fork" }); expect(h.requests).toHaveLength(2);
  h.gate.resolve({ approvalId: h.requests.at(-1)!.approvalId, approved: false }); expect((await fork).approved).toBe(false);
  h.gate.followDeclined("worker", "parent"); h.gate.setSessionPolicy("worker", { onPrompt: "refuse", reason: "synthetic worker refusal" });
  expect((await h.gate.request({ ...h.params, sessionId: "worker" })).approved).toBe(false);
  expect(h.gate.sessionGrants("fork").categories).toEqual([]); expect(h.gate.sessionGrants("worker").categories).toEqual([]);
});

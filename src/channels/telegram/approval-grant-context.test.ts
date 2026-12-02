import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/index.js";
import { createEmptySessionState, withNewSessionBirth } from "../../session/session-state.js";
import { captureTelegramGrantContext } from "./approval-grant-context.js";

function fixture() {
  let state = withNewSessionBirth(createEmptySessionState({ id: "chat", workingDir: process.cwd() }));
  let allowed = true, routed = true;
  const requests: ApprovalRequest[] = [];
  const approvals = new ApprovalGate({ level: 1, emit: request => requests.push(request) });
  const decision = approvals.request({ sessionId: "chat", tool: "os.shell.run", category: "shell", commandShape: "git", reason: "inert fixture" });
  void decision.catch(() => undefined);
  const request = requests[0]!;
  const deps = { approvals, loadSession: () => state, allowed: () => allowed, routed: () => routed };
  return { deps, request, replace: () => { state = withNewSessionBirth(state); }, block: () => { allowed = false; }, unroute: () => { routed = false; },
    finish: () => approvals.resolve({ approvalId: request.approvalId, approved: false }) };
}
it("binds the actual gate request to its stored chat birth without registering a grant", () => {
  const f = fixture();
  try {
    expect(captureTelegramGrantContext(f.deps, { ...f.request })).toBeNull();
    const current = captureTelegramGrantContext(f.deps, f.request)!; expect(current()).toBe(true);
    expect(f.deps.approvals.sessionGrants("chat")).toEqual({ categories: [], shapes: [] });
    f.replace(); expect(current()).toBe(false);
  } finally { f.finish(); }
});
it.each(["egress", "route", "reset", "closed"])("retires the captured context after %s", mode => {
  const f = fixture();
  try {
    const current = captureTelegramGrantContext(f.deps, f.request)!;
    if (mode === "egress") f.block();
    if (mode === "route") f.unroute();
    if (mode === "reset") f.deps.approvals.clearSessionGrants("chat");
    if (mode === "closed") f.finish();
    expect(current()).toBe(false);
  } finally { f.finish(); }
});
it.each(["missing", "legacy", "other", "throws"])("fails closed on %s session reads", kind => {
  const f = fixture();
  try {
    expect(captureTelegramGrantContext({ ...f.deps, loadSession: () => {
      if (kind === "throws") throw new Error("synthetic private path");
      if (kind === "missing") return null;
      const state = createEmptySessionState({ id: kind === "other" ? "another" : "chat", workingDir: process.cwd() });
      return kind === "legacy" ? { ...state, birthId: undefined } : withNewSessionBirth(state);
    } }, f.request)).toBeNull();
  } finally { f.finish(); }
});

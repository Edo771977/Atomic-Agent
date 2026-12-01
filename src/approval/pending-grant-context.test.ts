import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "./approval-gate.js";

type ContextGate = ApprovalGate & { capturePendingGrantContext(id: string): (() => boolean) | null };
function fixture() {
  const emitted: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => emitted.push(request) }) as ContextGate;
  const open = (sessionId = "chat", signal?: AbortSignal) => {
    const result = gate.request({ sessionId, tool: "os.shell.run", category: "shell", reason: "inert fixture", commandShape: "git" }, { signal });
    void result.catch(() => undefined);
    return emitted.at(-1)!;
  };
  return { gate, open };
}

it("captures a read-only pending context without recording any grant", () => {
  const { gate, open } = fixture(); const request = open();
  try {
    expect(typeof gate.capturePendingGrantContext).toBe("function");
    expect(gate.capturePendingGrantContext("unknown")).toBeNull();
    expect(gate.capturePendingGrantContext(request.approvalId)!()).toBe(true);
    expect(gate.sessionGrants("chat")).toEqual({ categories: [], shapes: [] });
  } finally { gate.reject(request.approvalId, "fixture cleanup"); }
});

it("invalidates an offered context on session reset without invalidating another chat", () => {
  const { gate, open } = fixture(); const first = open(), other = open("other");
  try {
    const old = gate.capturePendingGrantContext(first.approvalId)!;
    const unaffected = gate.capturePendingGrantContext(other.approvalId)!;
    gate.clearSessionGrants("chat");
    expect(old()).toBe(false); expect(unaffected()).toBe(true);
    expect(gate.capturePendingGrantContext(first.approvalId)!()).toBe(true);
    expect(old()).toBe(false);
    gate.clearSessionGrants(); expect(unaffected()).toBe(false);
  } finally { gate.reject(first.approvalId, "fixture cleanup"); gate.reject(other.approvalId, "fixture cleanup"); }
});

it("drops the old turn context after abort even if the same chat requests another approval", () => {
  const { gate, open } = fixture(); const controller = new AbortController(); const first = open("chat", controller.signal);
  const old = gate.capturePendingGrantContext(first.approvalId)!;
  controller.abort(); const next = open();
  try {
    expect(old()).toBe(false); expect(gate.capturePendingGrantContext(first.approvalId)).toBeNull();
    expect(gate.capturePendingGrantContext(next.approvalId)!()).toBe(true);
  } finally { gate.reject(next.approvalId, "fixture cleanup"); }
});

it("consumes context when any surface resolves the pending request", () => {
  const { gate, open } = fixture(); const request = open();
  const current = gate.capturePendingGrantContext(request.approvalId)!;
  expect(gate.resolve({ approvalId: request.approvalId, approved: false })).toBe(true);
  expect(current()).toBe(false); expect(gate.capturePendingGrantContext(request.approvalId)).toBeNull();
});

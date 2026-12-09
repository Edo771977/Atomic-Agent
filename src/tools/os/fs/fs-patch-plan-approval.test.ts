import { beforeEach, expect, it, vi } from "vitest";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import { buildOsFsPatchTool } from "./fs-patch.js";
import type { ToolContext } from "../../tool-registry.js";

// Every mutation sink is inert. Planning reads only this virtual file map;
// no tool write, unlink or mkdir reaches a real filesystem.
const io = vi.hoisted(() => ({ files: new Map<string, string>(), writes: vi.fn(), deletes: vi.fn(), mkdirs: vi.fn() }));
vi.mock("node:fs/promises", async original => {
  const actual = await original<typeof import("node:fs/promises")>();
  return { ...actual,
    realpath: vi.fn(async (path: unknown, ...args: unknown[]) => String(path).includes("patch identity inert") ? String(path) : Reflect.apply(actual.realpath, actual, [path, ...args])),
    stat: vi.fn(async (path: unknown, ...args: unknown[]) => {
      if (String(path).includes("patch identity inert")) {
        if (!io.files.has(String(path))) throw Object.assign(Error("missing virtual file"), { code: "ENOENT" });
        return { isFile: () => true };
      }
      return Reflect.apply(actual.stat, actual, [path, ...args]);
    }),
    readFile: vi.fn(async (path: unknown, ...args: unknown[]) => io.files.has(String(path)) ? io.files.get(String(path))! : Reflect.apply(actual.readFile, actual, [path, ...args])),
    writeFile: io.writes, unlink: io.deletes, mkdir: io.mkdirs,
  };
});

const root = join(realpathSync.native(tmpdir()), "patch identity inert", "project with spaces");
const target = join(root, "file with spaces.txt");
const ctx: ToolContext = { workingDir: root, sessionId: "patch-plan-review", stepIndex: 0, signal: new AbortController().signal };
const patch = (text = "changed", file = "file with spaces.txt") => `*** Begin Patch\n*** Update File: ${file}\n@@\n-before\n+${text}\n*** End Patch`;
beforeEach(() => { io.files.clear(); io.files.set(target, "before\n"); vi.clearAllMocks(); });
function fixture(smart: boolean, accept = false) {
  const requests: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: accept }); } });
  const reviewer = { enabled: () => smart, review: vi.fn(async () => ({ risk: "medium" as const, reason: "inert review fixture" })) };
  gate.setRiskReviewer(reviewer);
  return { requests, reviewer, tool: buildOsFsPatchTool({ approvals: gate, approvalRequired: true }) };
}
const noWrites = () => { expect(io.writes).not.toHaveBeenCalled(); expect(io.deletes).not.toHaveBeenCalled(); expect(io.mkdirs).not.toHaveBeenCalled(); };
it.each([[false, "LF"], [true, "LF"], [false, "CRLF"], [true, "CRLF"]] as const)("keeps a denied plan denied after equivalent transport formatting (smart: %s, %s)", async (smart, format) => {
  const f = fixture(smart);
  await expect(f.tool.run({ patch: patch(), apply: true }, ctx)).rejects.toThrow();
  // If identity is mistakenly changed, this fake reviewer would allow it.
  // Only an inert sink could observe that decision; no disk write is possible.
  f.reviewer.review.mockResolvedValue({ risk: "low", reason: "inert review fixture" } as never);
  const equivalent = format === "LF" ? patch() + "\n" : patch().replaceAll("\n", "\r\n");
  await expect(f.tool.run({ patch: equivalent, apply: true }, ctx)).rejects.toMatchObject({ declinedEarlier: true });
  noWrites();
  expect(f.requests).toHaveLength(1); expect(f.reviewer.review).toHaveBeenCalledTimes(smart ? 1 : 0);
});
it("keeps the same ordered path/result plan denied when independent operations are reordered", async () => {
  const other = join(root, "other.txt"); io.files.set(other, "before\n"); const f = fixture(false);
  const body = (file: string) => `*** Update File: ${file}\n@@\n-before\n+changed`;
  const wrap = (parts: string[]) => `*** Begin Patch\n${parts.join("\n")}\n*** End Patch`;
  await expect(f.tool.run({ patch: wrap([body("other.txt"), body("file with spaces.txt")]), apply: true }, ctx)).rejects.toThrow();
  await expect(f.tool.run({ patch: wrap([body("file with spaces.txt"), body("other.txt")]), apply: true }, ctx)).rejects.toMatchObject({ declinedEarlier: true });
  expect(f.requests).toHaveLength(1); noWrites();
});
it("requires a new decision when actual planned bytes change, preserving indentation and trailing spaces", async () => {
  const f = fixture(false);
  for (const text of ["  changed ", " changed ", " changed"]) await expect(f.tool.run({ patch: patch(text), apply: true }, ctx)).rejects.toThrow();
  expect(f.requests).toHaveLength(3); noWrites();
});
it("uses planned output rather than raw patch bytes when an untouched source suffix changes", async () => {
  const f = fixture(false); io.files.set(target, "before\n  old suffix \n");
  await expect(f.tool.run({ patch: patch(), apply: true }, ctx)).rejects.toThrow();
  io.files.set(target, "before\n  new suffix \n");
  await expect(f.tool.run({ patch: patch(), apply: true }, ctx)).rejects.toThrow();
  expect(f.requests).toHaveLength(2); noWrites();
});
it("preserves source CRLF and meaningful spaces when an ordinary plan is explicitly accepted into the inert sink", async () => {
  io.files.set(target, "before\r\n"); const f = fixture(false, true);
  expect((await f.tool.run({ patch: patch("  changed "), apply: true }, ctx)).status).toBe("ok");
  expect(io.writes).toHaveBeenCalledWith(target, "  changed \r\n", "utf8"); expect(io.deletes).not.toHaveBeenCalled();
});
it("distinguishes deleting, writing an empty file and moving to different destinations", async () => {
  io.files.set(target, "before");
  const texts = [
    "*** Begin Patch\n*** Delete File: file with spaces.txt\n*** End Patch",
    patch(""),
    patch().replace("@@", "*** Move to: moved-a.txt\n@@"),
    patch().replace("@@", "*** Move to: moved-b.txt\n@@"),
  ];
  const fingerprints: string[] = [];
  for (const text of texts) {
    const f = fixture(false); await expect(f.tool.run({ patch: text, apply: true }, ctx)).rejects.toThrow();
    fingerprints.push(f.requests[0]!.preview!.match(/SHA-256: ([a-f0-9]{64})/)![1]!);
  }
  expect(new Set(fingerprints).size).toBe(texts.length); noWrites();
});


// Revised plans on declined targets must wait for an explicit human answer.
// These tests retain the virtual filesystem and inert write sinks above.
function correctionFixture(smart: boolean) {
  const requests: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => {
    requests.push(request);
    if (requests.length === 1) gate.resolve({ approvalId: request.approvalId, approved: false });
  } });
  const reviewer = { enabled: () => smart, review: vi.fn(async () => ({ risk: "medium" as const, reason: "inert fixture" })) };
  gate.setRiskReviewer(reviewer);
  return { gate, requests, reviewer, tool: buildOsFsPatchTool({ approvals: gate, approvalRequired: true }) };
}
async function denyInitial(f: ReturnType<typeof correctionFixture>, initial = patch()) {
  await expect(f.tool.run({ patch: initial, apply: true }, ctx)).rejects.toThrow();
  f.reviewer.review.mockResolvedValue({ risk: "low", reason: "inert fixture" } as never);
  f.reviewer.review.mockClear(); noWrites();
}
async function waitForHuman(f: ReturnType<typeof correctionFixture>, text: string) {
  const count = f.requests.length, settled = vi.fn();
  const result = f.tool.run({ patch: text, apply: true }, ctx);
  void result.then(settled, settled);
  await vi.waitFor(() => expect(f.requests).toHaveLength(count + 1), { timeout: 500 });
  const pending = f.requests.at(-1)!;
  expect(f.gate.isPending(pending.approvalId)).toBe(true);
  expect(pending.oneShot).toBe(true); expect(pending.canTurn).toBe(false);
  expect(settled).not.toHaveBeenCalled(); expect(f.reviewer.review).not.toHaveBeenCalled(); noWrites();
  return { result, pending };
}
it.each([false, true].flatMap(smart => ["space", "tab", "blank line", "no newline"].map(variant => [smart, variant] as const)))("holds byte-significant corrections for a human with smart approval %s: %s", async (smart, variant) => {
  const f = correctionFixture(smart); await denyInitial(f);
    if (variant === "no newline") io.files.set(target, "before");
    const text = patch(variant === "space" ? "changed " : variant === "tab" ? "changed\t" : variant === "blank line" ? "changed\n+" : "changed");
    const { result, pending } = await waitForHuman(f, text);
    f.gate.resolve({ approvalId: pending.approvalId, approved: false });
    await expect(result).rejects.toThrow(); noWrites();
    const count = f.requests.length;
    await expect(f.tool.run({ patch: text + "\n", apply: true }, ctx)).rejects.toMatchObject({ declinedEarlier: true });
    expect(f.requests).toHaveLength(count); noWrites();
});
it("holds each target split from a declined multi-file plan for a human", async () => {
  const f = correctionFixture(true); io.files.set(join(root, "other.txt"), "before\n");
  const combined = patch().replace("*** End Patch", "*** Update File: other.txt\n@@\n-before\n+changed\n*** End Patch");
  await denyInitial(f, combined);
  for (const file of ["file with spaces.txt", "other.txt"]) {
    const { result, pending } = await waitForHuman(f, patch("changed", file));
    f.gate.resolve({ approvalId: pending.approvalId, approved: false });
    await expect(result).rejects.toThrow(); noWrites();
  }
});
it.each(["level", "session grant", "turn grant", "allow rule"])("does not let a %s answer a corrected declined plan", async mode => {
  const f = correctionFixture(false); await denyInitial(f);
  if (mode === "level") f.gate.setLevel(5);
  if (mode === "turn grant") vi.spyOn(f.gate.turnWrites, "covers").mockReturnValue(true);
  if (mode === "session grant") {
    const grant = f.gate.request({ sessionId: ctx.sessionId, tool: "os.fs.write", category: "fs_write_workspace", reason: "inert independent consent", targetPaths: [join(root, "independent.txt")] });
    f.gate.resolve({ approvalId: f.requests.at(-1)!.approvalId, approved: true, grant: "category" }); await grant;
  }
  if (mode === "allow rule") f.gate.setRules({ list: () => [{ id: "inert", decision: "allow", tool: "os.fs.patch", source: "user", createdAt: "2026-12-09" }], add: () => { throw Error("inert rule store"); }, remove: () => false });
  const { result, pending } = await waitForHuman(f, patch("conscious correction"));
  f.gate.resolve({ approvalId: pending.approvalId, approved: false }); await expect(result).rejects.toThrow(); noWrites();
});
it("applies an ordinary corrected plan only after the person consciously approves its exact bytes", async () => {
  const f = correctionFixture(true); await denyInitial(f);
  const { result, pending } = await waitForHuman(f, patch("  consciously corrected \t"));
  f.gate.resolve({ approvalId: pending.approvalId, approved: true, grant: "category" });
  expect((await result).status).toBe("ok");
  expect(io.writes).toHaveBeenCalledExactlyOnceWith(target, "  consciously corrected \t\n", "utf8");
  expect(f.gate.sessionGrants(ctx.sessionId).categories).not.toContain("fs_write_workspace");
  expect(io.deletes).not.toHaveBeenCalled();
});

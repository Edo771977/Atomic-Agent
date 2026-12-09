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

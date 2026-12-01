import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import type { CompressedToolResult } from "../../compressor/result-compressor.js";
import type { ToolContext } from "../tool-registry.js";
import { buildCanvasRenderTool } from "./canvas-render.js";

vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, writeFile: vi.fn(actual.writeFile) };
});
const realFs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
let root: string;
let work: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "canvas-write-races-"));
  work = join(root, "work");
  mkdirSync(work);
  vi.mocked(fsPromises.writeFile).mockReset().mockImplementation(realFs.writeFile);
});
afterEach(() => {
  vi.restoreAllMocks();
  if (existsSync(work) && lstatSync(work).isSymbolicLink()) unlinkSync(work);
  rmSync(root, { recursive: true, force: true });
});

function fixture(controller: AbortController, onPrompt?: (request: ApprovalRequest) => void) {
  const asked: ApprovalRequest[] = [];
  const approvals = new ApprovalGate({ emit: request => {
    asked.push(request);
    onPrompt?.(request);
    approvals.resolve({ approvalId: request.approvalId, approved: true });
  } });
  const tool = buildCanvasRenderTool({ approvals, approvalRequired: onPrompt !== undefined });
  const ctx: ToolContext = { workingDir: work, sessionId: "canvas-race", stepIndex: 0, signal: controller.signal };
  return { asked, tool, ctx };
}

async function settle(run: () => Promise<CompressedToolResult>): Promise<{ result?: CompressedToolResult; error?: unknown }> {
  try { return { result: await run() }; }
  catch (error) { return { error }; }
}

const args = { title: "Write race", html: "<p>Canvas content</p>" };

describe("canvas.render cancellation and file identity", () => {
  it("does not write or publish a canvas for a pre-aborted invocation", async () => {
    const controller = new AbortController();
    controller.abort();
    const { tool, ctx } = fixture(controller);
    const out = await settle(() => tool.run(args, ctx));

    expect(out.error).toMatchObject({ name: "AbortError" });
    expect(out.result?.details?.canvas).toBeUndefined();
    expect(readdirSync(work)).toEqual([]);
  });

  it("does not write or publish when cancelled during approval", async () => {
    const controller = new AbortController();
    const { asked, tool, ctx } = fixture(controller, () => controller.abort());
    const out = await settle(() => tool.run(args, ctx));

    expect(asked).toHaveLength(1);
    expect(out.error).toMatchObject({ name: "AbortError" });
    expect(out.result?.details?.canvas).toBeUndefined();
    expect(readdirSync(work)).toEqual([]);
  });

  it("preserves a foreign destination created while approval is pending", async () => {
    const controller = new AbortController();
    let foreignPath: string | undefined;
    const { asked, tool, ctx } = fixture(controller, request => {
      if (!request.preview || !isAbsolute(request.preview)) throw new Error("the file approval must identify its destination");
      foreignPath = request.preview;
      writeFileSync(foreignPath, "ForeignApprovalSentinel");
    });
    const out = await settle(() => tool.run(args, ctx));

    expect(asked).toHaveLength(1);
    expect(foreignPath).toBeDefined();
    expect(readFileSync(foreignPath!, "utf8")).toBe("ForeignApprovalSentinel");
    expect(out.result?.details?.canvas).toBeUndefined();
    expect(out.result?.status).not.toBe("ok");
  });

  it("does not write outside the approved parent when it becomes a junction during approval", async () => {
    const controller = new AbortController();
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "foreign.txt"), "OutsideSentinel");
    let swapped = false;
    const { asked, tool, ctx } = fixture(controller, () => {
      renameSync(work, join(root, "original-parent"));
      symlinkSync(outside, work, process.platform === "win32" ? "junction" : "dir");
      swapped = true;
    });
    const out = await settle(() => tool.run(args, ctx));

    expect(asked).toHaveLength(1);
    expect(swapped, out.error instanceof Error ? out.error.message : "parent swap must occur").toBe(true);
    expect(readdirSync(outside)).toEqual(["foreign.txt"]);
    expect(readFileSync(join(outside, "foreign.txt"), "utf8")).toBe("OutsideSentinel");
    expect(out.result?.details?.canvas).toBeUndefined();
    expect(out.result?.status).not.toBe("ok");
  });

  it("cancels after the write await, removes its own file and publishes no canvas", async () => {
    const controller = new AbortController();
    let intercepted = false;
    vi.mocked(fsPromises.writeFile).mockImplementation(async (...writeArgs) => {
      await realFs.writeFile(...writeArgs);
      if (readdirSync(work).length > 0) { intercepted = true; controller.abort(); }
    });
    const { tool, ctx } = fixture(controller);
    const out = await settle(() => tool.run(args, ctx));

    expect(intercepted).toBe(true);
    expect(out.error).toMatchObject({ name: "AbortError" });
    expect(out.result?.details?.canvas).toBeUndefined();
    expect(readdirSync(work)).toEqual([]);
  });

  it("preserves a foreign replacement after the write await instead of deleting it on cancellation", async () => {
    const controller = new AbortController();
    let foreignPath: string | undefined;
    vi.mocked(fsPromises.writeFile).mockImplementation(async (...writeArgs) => {
      await realFs.writeFile(...writeArgs);
      const created = readdirSync(work).map(name => join(work, name)).find(path => lstatSync(path).isFile());
      if (created && foreignPath === undefined) {
        renameSync(created, join(root, "owned-file-moved-aside.html"));
        foreignPath = created;
        writeFileSync(created, "ForeignReplacementSentinel");
        controller.abort();
      }
    });
    const { tool, ctx } = fixture(controller);
    const out = await settle(() => tool.run(args, ctx));

    expect(foreignPath).toBeDefined();
    expect(out.error).toMatchObject({ name: "AbortError" });
    expect(out.result?.details?.canvas).toBeUndefined();
    expect(readFileSync(foreignPath!, "utf8")).toBe("ForeignReplacementSentinel");
  });
});

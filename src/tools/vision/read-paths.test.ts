import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/index.js";
import { isInside } from "../../approval/fanout-scope.js";
import { OpenAiProvider } from "../../llm/provider/openai/openai-provider.js";
import { confineReads } from "../read-scope/confine-reads.js";
import { isScratchPath } from "../read-scope/read-scope.js";
import { ToolRegistry } from "../tool-registry.js";
import { buildVisionDescribeTool } from "./describe.js";
import * as images from "./load-image.js";

function outsideScratchFixture(): string {
  for (const dir of [dirname(process.cwd()), homedir()]) {
    if (isScratchPath(dir) || isInside(resolve(process.cwd()), resolve(dir))) continue;
    try { return mkdtempSync(join(dir, ".vision-outside-")); } catch { /* Try another writable non-scratch parent. */ }
  }
  throw new Error("vision scope fixture needs a writable directory outside cwd and OS scratch");
}

describe("vision canonical read scope at registered dispatch", () => {
  let root: string;
  let outside: string;
  let work: string;
  let target: string;
  let alias: string;
  let approved: boolean;
  let prompts: ApprovalRequest[];
  let registry: ToolRegistry;
  let sent: ReturnType<typeof vi.fn>;
  let observed: ReturnType<typeof vi.fn<ToolRegistry["observeDispatch"]>>;

  beforeEach(() => {
    // Work under scratch deliberately, covering checkouts rooted in /tmp too.
    root = mkdtempSync(join(tmpdir(), ".vision-read-")); work = join(root, "work");
    outside = outsideScratchFixture(); mkdirSync(work);
    expect(isScratchPath(outside)).toBe(false);
    expect(isInside(resolve(process.cwd()), outside)).toBe(false);
    target = join(outside, "image.png");
    writeFileSync(target, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    // Directory junctions exercise realpath on Windows without symlink privileges.
    symlinkSync(outside, join(work, "linked"), process.platform === "win32" ? "junction" : "dir");
    alias = join(work, "linked", "image.png"); approved = false; prompts = [];
    const gate = new ApprovalGate({ level: 3, emit: request => {
      prompts.push(request);
      queueMicrotask(() => gate.resolve({ approvalId: request.approvalId, approved }));
    } });
    sent = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "description" } }] }), { headers: { "content-type": "application/json" } }));
    const provider = new OpenAiProvider({ id: "local", baseUrl: "http://127.0.0.1:9000", defaultChatModel: "vision", supportsVision: true, apiKey: "", fetchImpl: sent as typeof fetch });
    observed = vi.fn<ToolRegistry["observeDispatch"]>(); registry = new ToolRegistry({ onDispatch: observed });
    registry.register(buildVisionDescribeTool({ provider, maxImageBytes: 1000, maxImagesPerCall: 3 }));
    confineReads(registry, { grantedDirs: () => [], readScope: () => "working-dir", approvals: { approvals: gate, approvalRequired: true } });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    expect(resolve(root).startsWith(join(tmpdir(), ".vision-read-"))).toBe(true);
    rmSync(root, { recursive: true, force: true });
    expect(basename(outside).startsWith(".vision-outside-")).toBe(true);
    expect(isScratchPath(outside)).toBe(false);
    rmSync(outside, { recursive: true, force: true });
  });
  const ctx = () => ({ sessionId: "vision-reader", workingDir: work, stepIndex: 0, signal: new AbortController().signal });

  it("asks about the real outside target and refuses before image bytes or transmission", async () => {
    const read = vi.spyOn(images, "loadImageFile");
    const result = await registry.invoke("vision.describe", { path: alias, prompt: "describe" }, ctx());
    expect(result.status).toBe("error"); expect(prompts).toHaveLength(1);
    expect(JSON.stringify(prompts)).toContain("outside");
    expect(read).not.toHaveBeenCalled(); expect(sent).not.toHaveBeenCalled();
  });

  it("observes the real target for taint and reads exactly the approved path", async () => {
    approved = true;
    const read = vi.spyOn(images, "loadImageFile");
    expect((await registry.invoke("vision.describe", { path: alias, prompt: "describe" }, ctx())).status).toBe("ok");
    expect(observed).toHaveBeenCalledWith("vision.describe", expect.objectContaining({ path: target }), expect.anything());
    expect(prompts).toHaveLength(1);
    expect(read).toHaveBeenCalledWith(target, work, expect.anything()); expect(sent).toHaveBeenCalledOnce();
    expect(observed.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]!);
  });

  it("checks every path in a mixed image batch before reading any image", async () => {
    const inside = join(work, "inside.png"); writeFileSync(inside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const read = vi.spyOn(images, "loadImageFile");
    const result = await registry.invoke("vision.describe", { paths: [inside, alias], prompt: "describe" }, ctx());
    expect(result.status).toBe("error"); expect(prompts).toHaveLength(1);
    expect(read).not.toHaveBeenCalled(); expect(sent).not.toHaveBeenCalled();
  });

  it("still permits an image whose real target is inside the working directory", async () => {
    const inside = join(work, "image.png"); writeFileSync(inside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    symlinkSync(work, join(root, "into-work"), process.platform === "win32" ? "junction" : "dir");
    expect((await registry.invoke("vision.describe", { path: join(root, "into-work", "image.png"), prompt: "describe" }, ctx())).status).toBe("ok");
    expect(prompts).toHaveLength(0); expect(sent).toHaveBeenCalledOnce();
  });
});

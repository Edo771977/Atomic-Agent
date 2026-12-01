import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import type { ToolContext } from "../tool-registry.js";
import { buildCanvasRenderTool } from "./canvas-render.js";

const INPUT_BYTES = 1024 * 1024;
const PAGE_BYTES = 2 * INPUT_BYTES;
const SCRIPT_BYTES = 256 * 1024;
const marker = "__atomicCanvasExecutedSentinel";
const globals = globalThis as unknown as Record<string, unknown>;
let work: string;

beforeEach(() => { work = mkdtempSync(join(tmpdir(), "canvas-boundaries-")); delete globals[marker]; });
afterEach(() => { delete globals[marker]; rmSync(work, { recursive: true, force: true }); });

function fixture() {
  const asked: ApprovalRequest[] = [];
  const approvals = new ApprovalGate({ emit: request => {
    asked.push(request);
    approvals.resolve({ approvalId: request.approvalId, approved: true });
  } });
  const tool = buildCanvasRenderTool({ approvals, approvalRequired: true });
  const ctx: ToolContext = { workingDir: work, sessionId: "canvas-boundary", stepIndex: 0, signal: new AbortController().signal };
  return { asked, tool, ctx };
}

async function refusesBeforeApproval(args: Record<string, unknown>) {
  const { asked, tool, ctx } = fixture();
  const result = await tool.run(args, ctx);
  expect(result.status).toBe("error");
  expect(result.details?.canvas).toBeUndefined();
  expect(asked).toEqual([]);
  expect(readdirSync(work)).toEqual([]);
}

describe("canvas.render bounded validation before approval", () => {
  it("bounds Unicode HTML by UTF-8 bytes even below one million characters", async () => {
    const html = `<p>${"é".repeat(600_000)}</p>`;
    expect(html.length).toBeLessThan(1_000_000);
    expect(Buffer.byteLength(html, "utf8")).toBeGreaterThan(INPUT_BYTES);
    await refusesBeforeApproval({ title: "Unicode", html });
  });

  it("bounds chart labels and subtitle together rather than each string separately", async () => {
    const labels = ["a".repeat(300_000), "b".repeat(300_000)];
    const subtitle = "c".repeat(500_000);
    expect(Buffer.byteLength(labels.join("") + subtitle, "utf8")).toBeGreaterThan(INPUT_BYTES);
    await refusesBeforeApproval({ title: "Aggregate", chart: "table", labels, values: [1, 2], subtitle });
  });

  it("bounds the produced page after chart escaping expands an otherwise bounded input", async () => {
    const label = "&".repeat(450_000);
    expect(Buffer.byteLength(label, "utf8")).toBeLessThan(INPUT_BYTES);
    expect(Buffer.byteLength("&amp;".repeat(label.length), "utf8")).toBeGreaterThan(PAGE_BYTES);
    await refusesBeforeApproval({ title: "Escaped", chart: "table", labels: [label], values: [1] });
  });

  it("refuses sixty-five valid inline script tags before approval", async () => {
    const html = Array.from({ length: 65 }, (_, n) => `<script>var item${n} = ${n};</script>`).join("");
    await refusesBeforeApproval({ title: "Script count", html });
  });

  it("rejects a finite run of unclosed script openings before approval", async () => {
    const html = "<script>".repeat(8_000);
    expect(html.length).toBe(64_000);
    await refusesBeforeApproval({ title: "Unclosed scripts", html });
  });

  it("refuses a classic script body one byte above 256 KiB", async () => {
    const body = `/*${"x".repeat(SCRIPT_BYTES - 3)}*/`;
    expect(Buffer.byteLength(body, "utf8")).toBe(SCRIPT_BYTES + 1);
    await refusesBeforeApproval({ title: "Script bytes", html: `<script>${body}</script>` });
  });

  it("bounds classic script bytes in aggregate across individually small scripts", async () => {
    const body = `/*${"x".repeat(140_000)}*/`;
    expect(Buffer.byteLength(body, "utf8")).toBeLessThan(SCRIPT_BYTES);
    expect(2 * Buffer.byteLength(body, "utf8")).toBeGreaterThan(SCRIPT_BYTES);
    await refusesBeforeApproval({ title: "Combined scripts", html: `<script>${body}</script><script>${body}</script>` });
  });

  it("rejects invalid JavaScript before asking for approval or writing a file", async () => {
    await refusesBeforeApproval({ title: "Invalid script", html: "<script>const broken = ;</script>" });
  });

  it("accepts a syntactically valid throwing script without executing it in any context", async () => {
    const { asked, tool, ctx } = fixture();
    const body = `globalThis.${marker} = true; throw new Error("canvas validation must not execute JavaScript");`;
    const result = await tool.run({ title: "Compile only", html: `<script>${body}</script>` }, ctx);

    expect(result.status).toBe("ok");
    expect(globals[marker]).toBeUndefined();
    expect(asked).toHaveLength(1);
    const path = (result.details?.canvas as { path: string } | undefined)?.path;
    expect(path).toBeDefined();
    expect(readFileSync(path!, "utf8")).toContain(body);
  });
});

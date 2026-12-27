import { expect, it, vi } from "vitest";
import { capBatchSummaries } from "../agent/batch-summary-cap.js";
import { compressToolResult } from "../compressor/result-compressor.js";
import { osClipboardReadTool } from "./os/clipboard.js";
import { makeCtx } from "./os/git/test-helpers.js";
import { ToolRegistry } from "./tool-registry.js";
import { SPILL_TOOLS } from "./tool-output-spill.js";

const read = vi.hoisted(() => vi.fn<() => Promise<string>>());
vi.mock("clipboardy", () => ({ default: { read } }));

const secret = "FixtureOnly7-PrivateToken-82";
const knownSecrets = () => [{ label: "fixture", value: secret, exact: true }];
const ctx = makeCtx(process.cwd());
const rows = Array.from({ length: 6000 }, (_, i) => String(i + 1).padStart(4, "0")).join("\n");

it("counts the hidden clipboard suffix even after sharing a batch, without spill", async () => {
  const registry = new ToolRegistry({ knownSecrets });
  registry.register(osClipboardReadTool);
  const input = "first\n\n" + rows;
  read.mockResolvedValue(input);
  const result = await registry.invoke("os.clipboard.read", {}, ctx);
  expect(SPILL_TOOLS.has(result.tool)).toBe(false);
  expect(result.details.fullOutputPath).toBeUndefined();
  expect(result.truncated).toBe(true);
  expect(result.summary.length).toBeLessThanOrEqual(8000);
  expect((result.summary + " (truncated)").length).toBeLessThanOrEqual(8000);
  const batch = capBatchSummaries([result, result, result], [{}, {}, {}], 6000);
  for (const summary of [result.summary, ...batch]) {
    expect(summary.startsWith("first\n\n0001")).toBe(true);
    const match = /\n… \[(\d+) chars cut\]$/.exec(summary)!;
    expect(Number(match[1])).toBe(input.length - match.index);
    expect(summary.slice(0, match.index)).toBe(input.slice(0, match.index));
  }
  expect(batch.every(s => s.length <= 2000)).toBe(true);
  expect(batch.every(s => (s + " (truncated)").length <= 2000)).toBe(true);
  const cloud = await registry.invoke(result.tool, {}, { ...ctx, modelMode: "cloud" });
  expect(cloud.summary).toBe(input);
  expect(cloud.truncated).toBe(false);
});

it("masks a configured value straddling a cut before taking any prefix", async () => {
  const registry = new ToolRegistry({ knownSecrets });
  registry.register(osClipboardReadTool);
  for (const at of [1978, 7959, 7968]) {
    read.mockResolvedValueOnce(".".repeat(at) + secret + rows);
    const result = await registry.invoke("os.clipboard.read", {}, ctx);
    expect(result.summary).not.toContain("Fixture");
    expect(result.fullOutput).not.toContain(secret);
    expect(result.summary.startsWith(".".repeat(at))).toBe(true);
  }
  read.mockResolvedValueOnce("🙂".repeat(5000));
  const result = await registry.invoke("os.clipboard.read", {}, ctx);
  expect(result.summary).not.toMatch(/[\ud800-\udbff]\n/);
});

it.each([
  ["os.git.diff", "diff --git a/a b/a\nBinary files a/a and b/a differ\ndiff --git a/old file b/new file\nsimilarity index 100%\nrename from old file\nrename to new file"],
  ["os.git.show", "commit deadbeef\nAuthor: Test"],
  ["os.git.blame", "deadbeef (Test) 1 | start"],
])("keeps the first lines of %s locally, including in incognito, and all bytes in cloud", async (tool, header) => {
  const registry = new ToolRegistry({ knownSecrets });
  const output = header + "\r\n\r\n" + rows + "\r\n";
  registry.register({ name: tool, description: "fixture", readonly: true,
    async run() {
      return compressToolResult({ tool, status: "ok", output }, { maxSummaryLength: 65536, maxTailLines: 4000 });
    } });
  for (const incognito of [false, true]) {
    const local = await registry.invoke(tool, {}, { ...ctx, incognito });
    expect(local.summary.startsWith(header + "\n\n0001")).toBe(true);
    expect(local.summary).not.toContain("6000");
    expect(local.truncated).toBe(true);
    expect(local.details.fullOutputPath).toBeUndefined();
  }
  expect((await registry.invoke(tool, {}, { ...ctx, modelMode: "cloud" })).summary).toBe(output);
});

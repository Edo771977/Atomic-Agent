import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate } from "../../approval/approval-gate.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import type { ToolContext } from "../tool-registry.js";
import { buildResearchDeepTool } from "./research-deep-tool.js";

const roots: string[] = [];
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const initialUrl = "https://docs.example.invalid/start";
const finalUrl = "https://docs.example.invalid/canonical";
const quote = "The open guide includes 24 indexed entries for readers.";
const args = { question: "How many indexed entries are there?", model: "fixture:reader", budgetUsd: 1, sourceUrls: [initialUrl] };

function fixture(options: { approve?: boolean; approvalRequired?: boolean; evidence?: boolean; ctx?: Partial<ToolContext> } = {}) {
  const workingDir = mkdtempSync(join(tmpdir(), "research-fixture-")); roots.push(workingDir);
  const ctx: ToolContext = {
    sessionId: "fixture", sessionBirthId: "birth", workingDir, stepIndex: 1,
    signal: new AbortController().signal, ...options.ctx,
  };
  const prompts: string[] = [];
  const reasons: string[] = [];
  const approvals = new ApprovalGate({
    level: 5,
    emit(request) {
      prompts.push(request.tool);
      reasons.push(request.reason);
      approvals.resolve({ approvalId: request.approvalId, approved: options.approve !== false });
    },
  });
  const invoke = vi.fn(async (_name: string, _args: Record<string, unknown>, context: ToolContext) => {
    if (options.evidence !== false) context.collectCrawlEvidence?.({ url: finalUrl, title: "Guide", text: quote, truncated: false });
    return compressToolResult({ tool: "os.web.crawl", status: "ok", output: quote });
  });
  const complete = vi.fn(async () => JSON.stringify({
    findings: [{ claim: "There are 24 indexed entries.", quote, url: "https://wrong.example.invalid/" }],
  }));
  const close = vi.fn();
  const prepareModel = vi.fn(async () => ({ complete, close }));
  const tool = buildResearchDeepTool({
    approvals, approvalRequired: options.approvalRequired ?? true, sources: { has: () => true, invoke },
    verifyOwner: vi.fn(), prepareModel,
  });
  return { tool, ctx, invoke, prepareModel, complete, close, prompts, reasons };
}

it("uses the guarded crawl dispatch and attributes a checked quote to the final collected source", async () => {
  const f = fixture();
  const result = await f.tool.run(args, f.ctx);
  expect(f.prompts).toContain("research.deep");
  expect(f.invoke).toHaveBeenCalledWith("os.web.crawl", expect.objectContaining({
    url: initialUrl, maxDepth: 0, maxPages: 1, useSitemap: false,
  }), expect.objectContaining({ sessionId: f.ctx.sessionId, sessionBirthId: f.ctx.sessionBirthId }));
  expect(f.complete).toHaveBeenCalledWith(expect.stringContaining("<<<UNTRUSTED WEB PAGE"), expect.any(AbortSignal));
  expect(result.details).toMatchObject({ verified: 1, unverified: 0, reportPath: expect.stringMatching(/research-.*\.md$/) });
  const report = readFileSync(String(result.details.reportPath), "utf8");
  expect(report).toContain(`[Guide](${finalUrl})`);
  expect(report).toContain(quote);
  expect(report).not.toContain("wrong.example.invalid");
  expect(readdirSync(f.ctx.workingDir)).toHaveLength(1);
  expect(f.close).toHaveBeenCalledOnce();
});

it.each([true, false])("does not fetch or call a model after explicit consent is declined (default prompting %s)", async approvalRequired => {
  const f = fixture({ approve: false, approvalRequired });
  expect((await f.tool.run(args, f.ctx)).status).toBe("error");
  expect(f.prompts).toEqual(["research.deep"]);
  expect(f.prepareModel).not.toHaveBeenCalled();
  expect(f.invoke).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
  expect(readdirSync(f.ctx.workingDir)).toEqual([]);
});

it("does not use crawl summaries as evidence and returns the report without an authorized writer", async () => {
  const f = fixture({ evidence: false, ctx: { toolFilter: name => name !== "os.fs.write" } });
  const result = await f.tool.run(args, f.ctx);
  expect(f.complete).not.toHaveBeenCalled();
  expect(result.details).toMatchObject({ reportPath: null, pagesRead: 0, verified: 0 });
  expect(result.summary).toContain("Research report not saved");
  expect(result.summary).toContain("no admitted static page text");
  expect(readdirSync(f.ctx.workingDir)).toEqual([]);
});

it.each<{ ctx: Partial<ToolContext> }>([
  { ctx: { guest: true } },
  { ctx: { incognito: true } },
  { ctx: { toolRole: "builder" } },
])("rejects a restricted caller before touching approval, either transport or files", async ({ ctx }) => {
  const f = fixture({ ctx });
  expect((await f.tool.run(args, f.ctx)).status).toBe("error");
  expect(f.prompts).toEqual([]);
  expect(f.prepareModel).not.toHaveBeenCalled();
  expect(f.invoke).not.toHaveBeenCalled();
  expect(readdirSync(f.ctx.workingDir)).toEqual([]);
});

const secondUrl = "https://docs.example.invalid/second";
const secondQuote = "The open guide includes 40 indexed entries for readers.";

function contrastingPages(approve = true) {
  const f = fixture({ approve });
  f.invoke.mockImplementation(async (_name, source, ctx) => {
    const second = source.url === secondUrl;
    ctx.collectCrawlEvidence?.({ url: String(source.url), text: second ? secondQuote : quote, truncated: false });
    return compressToolResult({ tool: "os.web.crawl", status: "ok", output: "inert" });
  });
  f.complete
    .mockResolvedValueOnce(JSON.stringify({ findings: [{ claim: "There are 24 entries.", quote }] }))
    .mockResolvedValueOnce(JSON.stringify({ findings: [{ claim: "There are 40 entries.", quote: secondQuote }] }));
  return f;
}

it("labels an opted-in contradiction and preserves both checked citations with the existing approved model", async () => {
  const f = contrastingPages();
  f.complete.mockResolvedValueOnce(JSON.stringify({ verdict: "different_measures", note: "The samples use different scopes." }));
  const result = await f.tool.run({ ...args, sourceUrls: [initialUrl, secondUrl], judgeContradictions: true }, f.ctx);
  expect(f.prepareModel).toHaveBeenCalledOnce();
  expect(f.complete).toHaveBeenCalledTimes(3);
  expect(f.reasons[0]).toContain("send checked quotes");
  expect(f.reasons[0]).toContain("shared USD cap of 1");
  const report = readFileSync(String(result.details.reportPath), "utf8");
  expect(report).toContain("Model review: different measures");
  expect(report).toContain(initialUrl);
  expect(report).toContain(secondUrl);
  expect(report).toContain(quote);
  expect(report).toContain(secondQuote);
});

it("rejects a caller-selected duration larger than the existing Research maximum before consent", async () => {
  const f = fixture();
  expect((await f.tool.run({ ...args, maxMinutes: 3 }, f.ctx)).status).toBe("error");
  expect(f.prompts).toEqual([]);
  expect(f.invoke).not.toHaveBeenCalled();
});

it("leaves numerical flags plain by default", async () => {
  const f = contrastingPages();
  const result = await f.tool.run({ ...args, sourceUrls: [initialUrl, secondUrl] }, f.ctx);
  expect(f.complete).toHaveBeenCalledTimes(2);
  expect(f.reasons[0]).not.toContain("send checked quotes");
  expect(result.summary).toContain("The figures may measure different things");
  expect(result.summary).not.toContain("Model review:");
});

it("applies the selected shorter timeout to an in-flight judge before publication", async () => {
  const f = contrastingPages();
  const timeout = new AbortController();
  const reason = new DOMException("fixture time elapsed", "TimeoutError");
  const spy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
  try {
    f.complete.mockImplementationOnce(async () => { timeout.abort(reason); throw new Error("transport cancelled"); });
    await expect(f.tool.run({
      ...args, sourceUrls: [initialUrl, secondUrl], judgeContradictions: true, maxMinutes: 1,
    }, f.ctx)).rejects.toBe(reason);
    expect(spy).toHaveBeenCalledExactlyOnceWith(60_000);
    expect(f.complete).toHaveBeenCalledTimes(3);
    expect(f.close).toHaveBeenCalledOnce();
    expect(readdirSync(f.ctx.workingDir)).toEqual([]);
  } finally {
    spy.mockRestore();
  }
});

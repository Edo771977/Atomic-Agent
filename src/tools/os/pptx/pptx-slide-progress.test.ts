import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import type { ToolContext } from "../../tool-registry.js";
import { layoutSlide } from "./pptx-layout.js";
import {
  THUMB_BULLETS,
  THUMB_CHARS,
  slideProgressLabel,
  slideProgressOf,
} from "./pptx-slide-progress.js";
import { parseBullet, type PptxDeckSpec, type PptxSlideSpec } from "./pptx-spec.js";
import { buildOsFsWritePptxTool } from "./write-pptx-tool.js";
import { createOfficePublicationScope } from "../office/office-publication.js";

/** ATO-2444: each slide of a deck, as it is laid out, for the chat to draw small. */
const deck = (slides: PptxSlideSpec[]): Pick<PptxDeckSpec, "slides" | "theme" | "accentColor"> => ({
  slides,
  theme: "dark",
  accentColor: "2F6FEB",
});
const slide = (over: Partial<Omit<PptxSlideSpec, "bullets">> & { bullets?: string[] } = {}): PptxSlideSpec => {
  const { bullets = [], ...rest } = over;
  return { title: "Topic", ...rest, bullets: bullets.map(parseBullet) };
};

describe("slideProgressOf", () => {
  it("names the slide's place, layout, theme and clipped text", () => {
    const long = "word ".repeat(40);
    const s = slide({ title: `Goals ${long}`, subtitle: "For Q3", bullets: ["One", "  Sub", ...Array(10).fill("More")] });
    const p = slideProgressOf(layoutSlide(s), 1, deck([slide(), s]));
    expect(p).toMatchObject({ index: 1, count: 2, layout: "two-column", subtitle: "For Q3", theme: "dark", accent: "2F6FEB", moved: 0 });
    expect(p.title.length).toBeLessThanOrEqual(THUMB_CHARS);
    expect(p.title.endsWith("…")).toBe(true);
    expect(p.bullets).toHaveLength(THUMB_BULLETS);
    expect(p.bullets.slice(0, 2)).toEqual(["One", "  Sub"]);
    expect(p).not.toHaveProperty("visual");
  });

  it("says which visual a slide carries and how many bullets went to the notes", () => {
    const chart = { type: "column" as const, categories: ["Q1"], series: [{ name: "EU", values: [1] }] };
    const p = slideProgressOf(layoutSlide(slide({ chart, bullets: ["a", "b", "c", "d", "e", "f"] })), 0, deck([slide()]));
    expect(p.visual).toBe("chart");
    expect(p.moved).toBeGreaterThan(0);
    expect(slideProgressOf(layoutSlide(slide({ table: [["A"], ["1"]] })), 0, deck([slide()])).visual).toBe("table");
    expect(slideProgressLabel(p)).toBe(`Slide 1 of 1 (${p.layout}): Topic`);
  });
});

describe("slideProgressOf: comparison", () => {
  it("sends both sides of a comparison, each its heading and first points (review of #2085)", () => {
    const s = slide({ bullets: ["Before", "  a", "  b", "  c", "  d", "  e", "After", "  f"] });
    const laid = layoutSlide(s);
    expect(laid.layout).toBe("comparison");
    const p = slideProgressOf(laid, 0, deck([s]));
    expect(p.bullets).toEqual(["Before", "  a", "  b", "After", "  f"]);
    expect(p.bullets.length).toBeLessThanOrEqual(THUMB_BULLETS);
  });
});

describe("os.fs.write_pptx: request-owned progress", () => {
  let dir: string;
  let gate: ApprovalGate;
  let prompts: ApprovalRequest[];
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "pptx-progress-"));
    prompts = [];
    gate = new ApprovalGate({
      level: 1,
      emit: (request) => {
        prompts.push(request);
        queueMicrotask(() => gate.resolve({ approvalId: request.approvalId, approved: true }));
      },
    });
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const ctx = (): ToolContext => ({ workingDir: dir, sessionId: "s-p", stepIndex: 0, signal: new AbortController().signal });

  it("holds real layout previews until approval, then reports them in order", async () => {
    const scope = createOfficePublicationScope("s-p", () => true, text => text);
    const context = ctx(); context.officePublication = scope.forCall({ ...context, tool: "os.fs.write_pptx", batchIndex: 0 })!;
    const tool = buildOsFsWritePptxTool({
      approvals: gate,
      approvalRequired: true,
    });
    const result = await tool.run(
      { path: "plan.pptx", slides: [{ title: "Plan", subtitle: "Team" }, { title: "Goals", bullets: ["Ship"] }, { title: "42%" }] },
      context,
    );
    expect(result.status).toBe("ok");
    const seen = scope.takeSlides(200);
    expect(seen.map(s => s.slide.index)).toEqual([0, 1, 2]);
    expect(seen.map(s => s.slide.layout)).toEqual(["title", "bullets", "big-number"]);
    expect(seen.map(s => s.fraction)).toEqual([1 / 3, 2 / 3, 1]);
    expect(seen[1]!.label).toBe("Slide 2 of 3 (bullets): Goals");
    expect(prompts).toHaveLength(1);
  });

  it("reports nothing for a deck refused before it is built", async () => {
    const scope = createOfficePublicationScope("s-p", () => true, text => text);
    const context = ctx(); context.officePublication = scope.forCall({ ...context, tool: "os.fs.write_pptx", batchIndex: 0 })!;
    const tool = buildOsFsWritePptxTool({ approvals: gate, approvalRequired: true });
    await expect(tool.run({ path: "bad.txt", slides: [{ title: "x" }] }, context)).rejects.toThrow(/\.pptx/);
    expect(scope.takeSlides(200)).toEqual([]);
  });
});

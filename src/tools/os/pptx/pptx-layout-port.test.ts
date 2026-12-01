import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildPptx } from "./pptx-build.js";
import { parseDeckSpec } from "./pptx-spec.js";

const points = (count: number) => Array.from({ length: count }, (_, i) => `Point ${i + 1}`);
const spec = (slides: Record<string, unknown>[]) => parseDeckSpec({ path: "deck.pptx", slides });

describe("W18.1 layout port", () => {
  it("keeps explicit layouts and reports automatic layouts", async () => {
    const deck = spec([{ title: "Agenda", layout: "bullets", bullets: points(8) }, { title: "42%" }]);
    expect(deck.slides[0]).toMatchObject({ layout: "bullets" });
    const built = await buildPptx({ spec: deck });
    expect(built).toMatchObject({ layouts: [{ layout: "bullets", moved: 2 }, { layout: "big-number", moved: 0 }] });
  });

  it("rejects unknown layout names instead of silently ignoring them", () => {
    expect(() => spec([{ title: "Agenda", layout: "bogus" }])).toThrow(/layout/);
  });

  it("moves overflow to notes without leaving the excess on the slide", async () => {
    const built = await buildPptx({ spec: spec([{ title: "Agenda", bullets: points(20) }]) });
    const zip = await JSZip.loadAsync(built.data);
    expect(await zip.file("ppt/slides/slide1.xml")!.async("text")).not.toContain("Point 20");
    expect(await zip.file("ppt/notesSlides/notesSlide1.xml")?.async("text")).toContain("Point 20");
  });

  it("refuses overflow that would exceed the existing notes limit without truncating it", async () => {
    const deck = spec([{ title: "Agenda", layout: "bullets", bullets: points(8), notes: "n".repeat(20_000) }]);
    await expect(buildPptx({ spec: deck })).rejects.toThrow(/notes.*20000/);
  });

  it("rejects an oversized aggregate spec within a bounded amount of work", () => {
    const started = performance.now();
    const slide = { title: "Agenda", bullets: Array<string>(40).fill("x".repeat(2_000)) };
    expect(() => spec(Array.from({ length: 120 }, () => slide))).toThrow(/budget/);
    expect(performance.now() - started).toBeLessThan(1_500);
  });

  it("bounds the number of note paragraphs before expanding them to XML", async () => {
    await expect(buildPptx({ spec: spec([{ title: "Notes", notes: "\n".repeat(2_000) }]) }))
      .rejects.toThrow(/notes.*paragraph/);
  });

  it("bounds the aggregate image bytes even when each image fits its individual limit", async () => {
    const data = Buffer.alloc(17 * 1024 * 1024);
    const image = { data, info: { kind: "png" as const, width: 1, height: 1 }, name: "inert.png" };
    const outcome = await buildPptx({
      spec: spec([{ title: "A", image: "a.png" }, { title: "B", image: "b.png" }]),
      images: new Map([[0, image], [1, image]]),
    }).then(() => "unexpected success", (error: Error) => error.message);
    expect(outcome).toMatch(/image.*budget/);
  });

  it("honors cancellation while building a multi-slide deck", async () => {
    const controller = new AbortController();
    const input = { spec: spec(Array.from({ length: 200 }, () => ({ title: "Title" }))), signal: controller.signal };
    const pending = buildPptx(input);
    const timer = setTimeout(() => controller.abort(new Error("cancel fixture")), 0);
    try { await expect(pending).rejects.toThrow(/cancel fixture|aborted/); }
    finally { clearTimeout(timer); }
  });

  it("bounds expanded package bytes even when repeated notes would compress very small", async () => {
    const notes = `${"&".repeat(19)}\n`.repeat(999);
    const slides = Array.from({ length: 200 }, (_, index) => ({
      title: "Notes", notes, ...(index < 2 ? { image: "inert.png" } : { table: [Array<string>(10).fill("&".repeat(1_000))] }),
    }));
    const image = { data: Buffer.alloc(16 * 1024 * 1024), info: { kind: "png" as const, width: 1, height: 1 }, name: "inert.png" };
    const outcome = await buildPptx({ spec: spec(slides), images: new Map([[0, image], [1, image]]) })
      .then(() => "unexpected success", (error: Error) => error.message);
    expect(outcome).toMatch(/package.*budget/);
  });

  it("refuses enormous chart labels before rendering their repeated XML caches", () => {
    expect(() => spec([{ title: "Chart", chart: {
      type: "column", categories: ["&".repeat(2_001)], series: [{ name: "Data", values: [1] }],
    } }])).toThrow(/chart.*2000/);
  });
});

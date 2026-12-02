import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { createOfficePublicationScope } from "../office/office-publication.js";
import { buildPptx } from "./pptx-build.js";
import { layoutSlide } from "./pptx-layout.js";
import { parseDeckSpec } from "./pptx-spec.js";

const comparison = ["Before", "  a", "  b", "  c", "  d", "  e", "After", "  f"];
const timeline = ["2024: Plan", "Q1 2025 - Build", "Jun 2025: Ship"];
const table = [["Plan", "Price"], ["Basic", "20"]];
const spec = (slides: Record<string, unknown>[]) => parseDeckSpec({ path: "test.pptx", slides });

describe("W18.1c source behavior", () => {
  it("fits table captions at the rendered master font and preserves overflow in notes", async () => {
    const first = "W".repeat(45) + " A"; const second = "W".repeat(45) + " B";
    const built = await buildPptx({ spec: spec([{ title: "Caption", table, bullets: [first, second] }]) });
    expect(built.layouts[0]).toEqual({ layout: "table", moved: 1 });
    const zip = await JSZip.loadAsync(built.data);
    const xml = await zip.file("ppt/slides/slide1.xml")!.async("text");
    const master = await zip.file("ppt/slideMasters/slideMaster1.xml")!.async("text");
    expect(master).toMatch(/<p:bodyStyle>[\s\S]*?<a:lvl1pPr[\s\S]*?sz="2400"/);
    expect(xml).toContain(first); expect(xml).not.toContain(second);
    expect(await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("text")).toContain(second);
  });
  it("selects the four new layouts from the actual content and slide position", async () => {
    const built = await buildPptx({ spec: spec([{ title: "Deck" }, { title: "Section" },
      { title: "Comparison", bullets: comparison }, { title: "Steps", bullets: timeline }, { title: "Prices", table }]) });
    expect(built.layouts.map(item => item.layout)).toEqual(["title", "section", "comparison", "timeline", "table"]);
  });

  it.each([
    ["section", {}], ["comparison", { bullets: comparison }],
    ["timeline", { bullets: timeline }], ["table", { table }],
  ])("accepts the authorized %s option on the existing tool", async (layout, fields) => {
    const deck = spec([{ title: "Named option", layout, ...fields as object }]);
    const built = await buildPptx({ spec: deck });
    expect(built.layouts[0]!.layout).toBe(layout);
  });

  it("fits wide letters more conservatively than equally many narrow letters", () => {
    const wide = layoutSlide(spec([{ title: "Wide", layout: "bullets", bullets: Array(6).fill("W".repeat(200)) }]).slides[0]!);
    const narrow = layoutSlide(spec([{ title: "Narrow", layout: "bullets", bullets: Array(6).fill("i".repeat(200)) }]).slides[0]!);
    expect(wide.moved).toBeGreaterThan(narrow.moved);
  });

  it("reports both comparison headings through the private call capability", () => {
    const deck = spec([{ title: "Comparison", bullets: comparison }]);
    const scope = createOfficePublicationScope("s", () => true, text => text);
    const call = scope.forCall({ sessionId: "s", tool: "os.fs.write_pptx", stepIndex: 0, batchIndex: 0, signal: new AbortController().signal })!;
    call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck); call.approveSlides();
    expect(scope.takeSlides(200)[0]?.slide.bullets).toEqual(["Before", "  a", "  b", "After", "  f"]);
  });

  it("masks a complete right comparison heading before clipping that newly selected text", () => {
    const deck = spec([{ title: "Comparison", bullets: [...comparison.slice(0, 6), "x".repeat(72) + "private-sentinel", "  right"] }]);
    const scope = createOfficePublicationScope("s", () => true, text => text.replaceAll("private-sentinel", "[redacted]"));
    const call = scope.forCall({ sessionId: "s", tool: "os.fs.write_pptx", stepIndex: 0, batchIndex: 0, signal: new AbortController().signal })!;
    call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck); call.approveSlides();
    const heading = scope.takeSlides(200)[0]!.slide.bullets[3]!;
    expect(heading).toContain("["); expect(heading).not.toContain("priv");
    expect(Buffer.byteLength(heading)).toBeLessThanOrEqual(96);
  });

  it("fits comparison sides independently and keeps both headings", async () => {
    const bullets = ["Left", ...Array.from({ length: 9 }, (_, i) => "  " + `Point ${i} ` + "wide words ".repeat(7)), "Right", "  short"];
    const deck = spec([{ title: "Uneven", layout: "comparison", bullets }]);
    const built = await buildPptx({ spec: deck });
    expect(built.layouts[0]!.layout).toBe("comparison"); expect(built.layouts[0]!.moved).toBeGreaterThan(2);
    const zip = await JSZip.loadAsync(built.data);
    expect(await zip.file("ppt/slides/slide1.xml")!.async("text")).toContain("Right");
    expect(await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("text")).toContain("Point 8");
  });
});

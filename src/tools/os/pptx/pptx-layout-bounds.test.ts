import { XMLParser, XMLValidator } from "fast-xml-parser";
import JSZip from "jszip";
import { expect, it } from "vitest";
import { buildPptx } from "./pptx-build.js";
import { parseDeckSpec } from "./pptx-spec.js";
import { SLIDE_HEIGHT, SLIDE_WIDTH } from "./pptx-xml.js";
import { wrappedLines } from "./pptx-text-measure.js";

const cases: Record<string, unknown>[] = [
  { title: "Section", layout: "section", bullets: ["overflow"] },
  { title: "Comparison", layout: "comparison", bullets: ["Left", ...Array.from({ length: 13 }, (_, i) => `  Point ${i}`), "Right", "  Only"] },
  { title: "Timeline", layout: "timeline", bullets: Array.from({ length: 7 }, (_, i) => `Step ${i + 1}: Work ${i}`) },
  { title: "Table", layout: "table", table: [["Header"], ["Cell"]], bullets: ["one", "two", "overflow"] },
];
const spec = (slides: Record<string, unknown>[]) => parseDeckSpec({ path: "test.pptx", slides });

it.each(cases)("keeps post-layout notes character and paragraph budgets for $layout", async slide => {
  await expect(buildPptx({ spec: spec([{ ...slide, notes: "n".repeat(20_000) }]) })).rejects.toThrow(/notes.*20000/);
  await expect(buildPptx({ spec: spec([{ ...slide, notes: "\n".repeat(999) }]) })).rejects.toThrow(/notes.*paragraph/);
});

it("keeps new renderer shapes unique, finite and inside the declared page", async () => {
  const built = await buildPptx({ spec: spec([
    { title: "<script>& Section", subtitle: "Escaped <data>", layout: "section" },
    { title: "Comparison", subtitle: "Lead", layout: "comparison", bullets: ["A", "  first", "B", "  second"] },
    { title: "Timeline", subtitle: "Lead", layout: "timeline", bullets: Array.from({ length: 6 }, (_, i) => `Step ${i + 1}: Work`) },
    { title: "Table", layout: "table", table: Array.from({ length: 30 }, () => Array(12).fill("<data>&")), bullets: ["caption"] },
  ]) });
  const zip = await JSZip.loadAsync(built.data);
  for (let i = 1; i <= 4; i++) {
    const xml = await zip.file(`ppt/slides/slide${i}.xml`)!.async("text");
    expect(XMLValidator.validate(xml)).toBe(true);
    const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map(match => match[1]);
    expect(new Set(ids).size).toBe(ids.length); expect(ids.length).toBeLessThanOrEqual(24);
    const walk = (value: unknown): void => {
      if (value === null || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (key === "a:xfrm" || key === "p:xfrm") {
          const transform = child as Record<string, Record<string, string>>;
          const offset = transform["a:off"], size = transform["a:ext"];
          if (offset && size) {
            const x = Number(offset["@_x"]), y = Number(offset["@_y"]), cx = Number(size["@_cx"]), cy = Number(size["@_cy"]);
            expect([x, y, cx, cy].every(n => Number.isSafeInteger(n) && n >= 0)).toBe(true);
            expect(x + cx).toBeLessThanOrEqual(SLIDE_WIDTH); expect(y + cy).toBeLessThanOrEqual(SLIDE_HEIGHT);
          }
        }
        walk(child);
      }
    };
    walk(new XMLParser({ ignoreAttributes: false }).parse(xml));
  }
  expect(await zip.file("ppt/slides/slide1.xml")!.async("text")).toContain("&lt;script&gt;&amp; Section");
});

it("keeps the existing page and aggregate-text admission limits for new layout options", () => {
  expect(() => spec(Array.from({ length: 201 }, () => ({ title: "Page", layout: "section" })))).toThrow(/at most 200/);
  const huge = { title: "Table", layout: "table", table: Array.from({ length: 30 }, () => Array(12).fill("x".repeat(1_000))) };
  expect(() => spec(Array.from({ length: 30 }, () => huge))).toThrow(/budget/);
});

it.each([5, 12, 24, 48])("fits every retained timeline slot and preserves every full step (%s repetitions)", async repeats => {
  const bodies = Array.from({ length: 6 }, (_, index) => (`Delivery milestone phase ${index} `).repeat(repeats).trim());
  const built = await buildPptx({ spec: spec([{ title: "Timeline", layout: "timeline", bullets: bodies.map((body, i) => `202${i}: ${body}`) }]) });
  const zip = await JSZip.loadAsync(built.data);
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("text");
  const notes = await zip.file("ppt/notesSlides/notesSlide1.xml")?.async("text") ?? "";
  for (const body of bodies) expect(xml + notes).toContain(body);
  if (built.layouts[0]!.layout !== "timeline") {
    expect(built.layouts[0]!.moved).toBeGreaterThan(0); return;
  }
  const shapes = new XMLParser({ ignoreAttributes: false }).parse(xml)["p:sld"]["p:cSld"]["p:spTree"]["p:sp"] as any[];
  const slots = shapes.filter(shape => {
    const id = Number(shape["p:nvSpPr"]["p:cNvPr"]["@_id"]);
    return id === 3 || (id >= 51 && id <= 55);
  });
  expect(slots.length + built.layouts[0]!.moved).toBe(bodies.length);
  for (const shape of slots) {
    const extent = shape["p:spPr"]["a:xfrm"]["a:ext"];
    const run = shape["p:txBody"]["a:p"]["a:r"];
    const pt = Number(run["a:rPr"]["@_sz"]) / 100;
    const required = wrappedLines(run["a:t"], Number(extent["@_cx"]), pt) * pt * 1.2 * 12_700;
    expect(required).toBeLessThanOrEqual(Number(extent["@_cy"]));
  }
});

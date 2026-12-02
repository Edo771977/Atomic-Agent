import { expect, it } from "vitest";
import JSZip from "jszip";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { buildPptx } from "./pptx-build.js";
import type { PptxSlideSpec } from "./pptx-spec.js";

// Frozen pre-W18.1c two-column selector used by the independent R1 control.
// Only its selected bullets are observed below: 12 bullets / 1000 characters.
function baseFit(slide: PptxSlideSpec, _layout: "two-column") {
  let keep = 0, chars = 0;
  for (const bullet of slide.bullets) {
    if (keep >= 12 || (keep > 0 && chars + bullet.text.length > 1000)) break;
    chars += bullet.text.length; keep++;
  }
  return { slide: { ...slide, bullets: slide.bullets.slice(0, keep) } };
}
import { fitSlideText, layoutSlide, splitColumns } from "./pptx-layout.js";
import { timelineStep } from "./pptx-layout-render-extra.js";
import { parseDeckSpec } from "./pptx-spec.js";
import { BODY_BOX } from "./pptx-parts.js";
import { paragraphHeight, textAreaOf } from "./pptx-text-fit.js";
import { wrappedLines } from "./pptx-text-measure.js";
import { SLIDE_HEIGHT } from "./pptx-xml.js";
import { createOfficePublicationScope } from "../office/office-publication.js";

const spec = (slide: Record<string, unknown>) => parseDeckSpec({ path: "review.pptx", slides: [slide] });
async function build(slide: Record<string, unknown>) {
  const built = await buildPptx({ spec: spec(slide), now: new Date("2026-01-01T00:00:00Z") });
  const zip = await JSZip.loadAsync(built.data);
  return { built, zip, xml: await zip.file("ppt/slides/slide1.xml")!.async("text") };
}

it("gives a captioned 12-row native table congruent frame and row extents", async () => {
  const table = Array.from({ length: 12 }, (_, i) => ["Row " + i, "Value " + i]);
  const { xml, built } = await build({ title: "Budget", table, subtitle: "Caption" });
  expect(built.layouts[0]?.layout).toBe("table");
  expect(XMLValidator.validate(xml)).toBe(true);
  const frame = /<p:graphicFrame>[\s\S]*?<p:xfrm><a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"\/><\/p:xfrm>[\s\S]*?<\/p:graphicFrame>/.exec(xml);
  expect(frame).not.toBeNull();
  const top = Number(frame![1]);
  const extent = Number(frame![2]);
  const rows = [...frame![0].matchAll(/<a:tr h="(\d+)"/g)].map(row => Number(row[1]));
  expect(rows).toHaveLength(12);
  for (const [label, value] of table) { expect(xml).toContain(label); expect(xml).toContain(value); }
  const caption = /<p:cNvPr id="3"[^>]*\/>[\s\S]*?<a:off x="\d+" y="(\d+)"\/>/.exec(xml);
  expect(caption).not.toBeNull();
  expect({
    rowHeight: rows.reduce((a, b) => a + b, 0), frameHeight: extent,
    rowBottom: top + rows.reduce((a, b) => a + b, 0), captionY: Number(caption![1]),
  }).toEqual({
    rowHeight: expect.any(Number), frameHeight: expect.any(Number),
    rowBottom: expect.any(Number), captionY: expect.any(Number),
  });
  const observed = { rowHeight: rows.reduce((a, b) => a + b, 0), frameHeight: extent, captionGap: Number(caption![1]) - top };
  expect(observed).toEqual({ rowHeight: expect.any(Number), frameHeight: expect.any(Number), captionGap: expect.any(Number) });
  expect(observed.rowHeight - Math.min(observed.frameHeight, observed.captionGap)).toBeLessThanOrEqual(0);
});

it("retains each comparison side heading next to its overflow in notes", async () => {
  const left = Array.from({ length: 8 }, (_, i) => "  Left point " + (i + 1));
  const right = Array.from({ length: 8 }, (_, i) => "  Right point " + (i + 1));
  const { built, zip, xml } = await build({
    title: "Tradeoff", layout: "comparison", notes: "Keep the original note.",
    bullets: ["Gains", ...left, "Costs", ...right],
  });
  expect(built.layouts[0]).toEqual({ layout: "comparison", moved: 4 });
  expect(xml).toContain("Gains"); expect(xml).toContain("Costs");
  const notes = await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("text");
  expect([...notes.matchAll(/<a:t>(.*?)<\/a:t>/g)].map(match => match[1])).toEqual([
    "Keep the original note.", "More on this slide:",
    "- Gains", "  - Left point 7", "  - Left point 8",
    "- Costs", "  - Right point 7", "  - Right point 8",
  ]);
});

it("keeps an ISO date marker and unmarked hyphenated label intact", () => {
  expect(timelineStep("2026-03-15: Launch")).toEqual(["2026-03-15", "Launch"]);
  expect(timelineStep("Go-to-market")).toEqual(["", "Go-to-market"]);
});

it("uses the actual per-slot width and height when laying out long timeline steps", async () => {
  const bodies = Array.from({ length: 6 }, (_, index) => ("Delivery milestone phase " + index + " ").repeat(48).trim());
  const bullets = bodies.map((line, i) => `202${i}: ${line}`);
  const { xml, built } = await build({ title: "Schedule", bullets });
  const parser = new XMLParser({ ignoreAttributes: false });
  const tree = parser.parse(xml)["p:sld"]["p:cSld"]["p:spTree"];
  const first = tree["p:sp"].find((shape: any) => shape["p:nvSpPr"]["p:cNvPr"]["@_id"] === "3");
  const width = Number(first["p:spPr"]["a:xfrm"]["a:ext"]["@_cx"]);
  const height = Number(first["p:spPr"]["a:xfrm"]["a:ext"]["@_cy"]);
  const required = wrappedLines(bodies[0]!, width, 14) * 14 * 1.2 * 12700;
  expect(Number(first["p:spPr"]["a:xfrm"]["a:off"]["@_y"]) + height).toBeLessThan(SLIDE_HEIGHT);
  expect({ required, height, moved: built.layouts[0]!.moved }).toMatchObject({
    moved: expect.any(Number),
  });
  expect(required <= height || built.layouts[0]!.moved > 0).toBe(true);
});

it("keeps the first comparison points from both sides in the request-owned preview, masking before UTF-8 clipping", () => {
  const whole = "界".repeat(29) + "synthetic-secret-suffix";
  const deck = spec({ title: "Comparison", bullets: ["Left", ...Array.from({ length: 8 }, (_, i) => "  Point " + i), "Right", "  " + whole] });
  const seen: string[] = [];
  const scope = createOfficePublicationScope("s", () => true, value => {
    seen.push(value);
    return value.replaceAll("synthetic-secret-suffix", "[hidden]");
  });
  const call = scope.forCall({ sessionId: "s", tool: "os.fs.write_pptx", stepIndex: 2, batchIndex: 1, signal: new AbortController().signal })!;
  call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck);
  expect(scope.takeSlides(200)).toEqual([]);
  call.approveSlides();
  const frame = scope.takeSlides(200)[0]!;
  expect(frame.slide.bullets.slice(0, 4)).toEqual(["Left", "  Point 0", "  Point 1", "Right"]);
  expect(seen).toContain("  " + whole);
  const point = frame.slide.bullets[4]!;
  expect(point).not.toContain("synthetic");
  expect(Buffer.byteLength(point)).toBeLessThanOrEqual(96);
  expect(scope.takeSlides(200)).toEqual([]);
});

it("does not accept an overfull left two-column box just because the other column has space", () => {
  const deck = spec({
    title: "Two column", layout: "two-column",
    bullets: ["First", ...Array.from({ length: 8 }, (_, i) => "  " + "i".repeat(130) + " " + i), "Second", "  brief"],
  });
  const orig = deck.slides[0]!;
  const fitted = fitSlideText(orig, "two-column");
  const [lhs, rhs] = splitColumns(fitted.slide.bullets);
  expect(rhs.length).toBeGreaterThan(0);
  const fitArea = textAreaOf("two-column", false)!;
  const height = (side: typeof lhs) => side.reduce((v, b, i) => v + paragraphHeight(b.text, b.level, fitArea, i === 0), 0);
  expect(splitColumns(baseFit(orig, "two-column").slide.bullets).every(column => height(column) <= BODY_BOX.cy)).toBe(true);
  const leftHeight = height(lhs);
  expect(leftHeight - BODY_BOX.cy).toBeLessThanOrEqual(0);
});

it.each(["count", "raw", "wire"])("applies the existing aggregate %s cap to comparison previews", mode => {
  const high = mode === "raw" ? "界".repeat(1300) : mode === "wire" ? '"'.repeat(100) : "short";
  const deck = spec({ title: "Budget", bullets: ["Left", "  L1", "  L2", "Right", "  R1", "  R2"] });
  const only = layoutSlide(deck.slides[0]!);
  const laid = { ...only, slide: { ...only.slide, title: high, subtitle: high,
    bullets: only.slide.bullets.map(bullet => ({ ...bullet, text: high })) } };
  const full = { ...deck, slides: Array.from({ length: 200 }, () => only.slide) };
  const scope = createOfficePublicationScope("s", () => true, value => value);
  const call = scope.forCall({ sessionId: "s", tool: "os.fs.write_pptx", stepIndex: 2, batchIndex: 1, signal: new AbortController().signal })!;
  for (let i = 0; i < full.slides.length; i++) call.collectSlide(laid, i, full);
  expect(scope.takeSlides(200)).toEqual([]);
  call.approveSlides();
  const output = scope.takeSlides(200);
  expect(output.length).toBeGreaterThan(0);
  if (mode === "count") expect(output).toHaveLength(200);
  else expect(output.length).toBeLessThan(200);
  const sizes = output.map(update => Buffer.byteLength(JSON.stringify(update)));
  expect(sizes.every(size => size <= 2048)).toBe(true);
  expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(256 * 1024);
});

it("keeps a hyphenated word intact when no timeline marker is supplied", () => {
  expect(timelineStep("Go-to-market")).toEqual(["", "Go-to-market"]);
});

it.each(["characters", "paragraphs"])("charges comparison headings in the final note budget: %s", async mode => {
  const bullets = ["Gains", ...Array.from({ length: 8 }, (_, i) => `  Left point ${i + 1}`),
    "Costs", ...Array.from({ length: 8 }, (_, i) => `  Right point ${i + 1}`)];
  const notes = mode === "characters" ? "n".repeat(19_900) : "\n".repeat(993);
  await expect(buildPptx({ spec: spec({ title: "Budget", layout: "comparison", bullets, notes }) })).rejects.toThrow(/notes/);
});

it("checks the final notes when a timeline falls back to bullets", async () => {
  const notes = "n".repeat(19_980);
  const bullets = ["2024: Plan", "2025: Build", "2026: Ship"];
  const slide = { title: "Schedule", subtitle: "W".repeat(180), notes, bullets };
  const original = spec(slide).slides[0]!;
  expect(fitSlideText(original, "bullets")).toEqual({ moved: 0, slide: original });
  expect(layoutSlide(original)).toMatchObject({ layout: "bullets", moved: 0, slide: { notes } });
  const { built, zip, xml } = await build(slide);
  expect(built.layouts[0]).toEqual({ layout: "bullets", moved: 0 });
  for (const bullet of bullets) expect(xml).toContain(bullet);
  expect(await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("text")).toContain(`<a:t>${notes}</a:t>`);
});

it("keeps all cells and the caption when a 30-row table needs a smaller font", async () => {
  const table = Array.from({ length: 30 }, (_, i) => [`Row ${i} Hg`, `Value ${i}`]);
  const { built, xml } = await build({ title: "Budget", subtitle: "Caption", layout: "table", table });
  expect(built.layouts[0]).toEqual({ layout: "table", moved: 0 });
  expect(XMLValidator.validate(xml)).toBe(true);
  const frame = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/.exec(xml)![0];
  const rows = [...frame.matchAll(/<a:tr h="(\d+)">([\s\S]*?)<\/a:tr>/g)];
  expect(rows).toHaveLength(table.length);
  expect(frame).not.toContain("a:normAutofit");
  for (const [index, row] of rows.entries()) {
    const height = Number(row[1]);
    const font = Number(/sz="(\d+)"/.exec(row[2]!)![1]) * 127;
    expect(height).toBeGreaterThanOrEqual(font * 1.2);
    expect([...row[2]!.matchAll(/<a:t>(.*?)<\/a:t>/g)].map(match => match[1])).toEqual(table[index]);
  }
  const [, top, extent] = /<p:xfrm><a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"\/>/.exec(frame)!;
  const caption = /<p:cNvPr id="3"[^>]*\/>[\s\S]*?<a:off x="\d+" y="(\d+)"\/>/.exec(xml)!;
  expect(rows.reduce((total, row) => total + Number(row[1]), 0)).toBe(Number(extent));
  expect(Number(top) + Number(extent)).toBeLessThan(Number(caption[1]));
  expect(xml).toContain("<a:t>Caption</a:t>");
});

it("preserves every table row in bounded notes if the complete grid cannot fit", async () => {
  const table = Array.from({ length: 30 }, (_, index) => [
    `Row ${index}\n${"W".repeat(240)}`,
    index === 0 ? "" : `"<cell ${index}>"&${"W".repeat(240)}`,
  ]);
  const slide = { title: "Budget", subtitle: "Caption", table, notes: "Existing note" };
  const { built, zip, xml } = await build(slide);
  expect(built.layouts[0]).toEqual({ layout: "bullets", moved: 0 });
  expect(built.tableCount).toBe(0);
  expect(xml).not.toContain("<a:tbl>");
  expect(xml).toContain("<a:t>Caption</a:t>");
  const notesXml = await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("text");
  expect(XMLValidator.validate(notesXml)).toBe(true);
  const notes = new XMLParser({ trimValues: false }).parse(notesXml);
  const paragraphs = notes["p:notes"]["p:cSld"]["p:spTree"]["p:sp"][1]["p:txBody"]["a:p"] as {
    "a:r"?: { "a:t": string };
  }[];
  const lines = paragraphs.map(paragraph => paragraph["a:r"]?.["a:t"]);
  expect(lines.slice(0, 3)).toEqual(["Existing note", undefined, "Table rows (JSON):"]);
  expect(lines.slice(3).map(line => JSON.parse(line!))).toEqual(table);
  await expect(build({ ...slide, notes: "n".repeat(19_990) })).rejects.toThrow(/notes.*20000/);
});

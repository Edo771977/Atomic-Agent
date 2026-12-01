import { expect, it } from "vitest";
import { layoutSlide } from "./pptx-layout.js";
import { parseDeckSpec } from "./pptx-spec.js";
import { slideProgressOf } from "./pptx-slide-progress.js";
import { createOfficePublicationScope } from "../office/office-publication.js";

const spec = (title = "Title") => parseDeckSpec({ path: "test.pptx", slides: [{ title }, { title: "Second" }] });
const binding = (signal = new AbortController().signal) => ({ sessionId: "s", tool: "os.fs.write_pptx", stepIndex: 2, batchIndex: 1, signal });
const mask = (text: string) => text.replaceAll("private-sentinel", "[redacted]");
it("masks a complete title before thumbnail clipping", () => {
  const deck = spec("x".repeat(72) + "private-sentinel");
  const value = slideProgressOf(layoutSlide(deck.slides[0]!), 0, deck, mask);
  expect(value.title).not.toContain("priv"); expect(value.title).toContain("[");
});

it.each(["abort", "close", "revoke", "generation", "finish"])("drops pending and late previews after %s", mode => {
  let allowed = true;
  const controller = new AbortController(); const deck = spec();
  const scope = createOfficePublicationScope("s", () => allowed, mask);
  const call = scope.forCall(binding(controller.signal))!;
  call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck); call.approveSlides();
  if (mode === "abort") controller.abort();
  if (mode === "close") scope.close();
  if (mode === "generation") scope.forCall(binding());
  if (mode === "finish") scope.finishCall(2, 1);
  if (mode === "revoke") { allowed = false; expect(scope.takeSlides()).toEqual([]); allowed = true; }
  call.collectSlide(layoutSlide(deck.slides[1]!), 1, deck); call.approveSlides();
  expect(scope.takeSlides(200)).toEqual([]);
});

it("uses current secrets at drain, removes framing, and projects only closed layout facts", () => {
  let secret = "not-yet-known";
  const scope = createOfficePublicationScope("s", () => true, text => text.replaceAll(secret, "[redacted]"));
  const deck = parseDeckSpec({ path: "test.pptx", slides: [{ title: "private-sentinel\r\nevent: forged\u0000", subtitle: "😀".repeat(100),
    notes: "secret-notes", bullets: Array.from({ length: 10 }, () => "private-sentinel"),
    chart: { type: "column", categories: ["secret-category"], series: [{ name: "secret-series", values: [4321] }] } } ] });
  const call = scope.forCall(binding())!;
  call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck); call.approveSlides();
  secret = "private-sentinel";
  const updates = scope.takeSlides(200); expect(updates).toHaveLength(1);
  const value = updates[0]!.slide;
  expect(Object.keys(value).sort()).toEqual(["index", "count", "layout", "title", "subtitle", "bullets", "visual", "moved", "theme"].sort());
  expect(JSON.stringify(updates)).not.toMatch(/private-sentinel|secret-notes|secret-category|secret-series|4321/);
  for (const text of [value.title, value.subtitle!, ...value.bullets]) {
    expect(text).not.toMatch(/[\x00-\x1f\x7f]/); expect(Buffer.byteLength(text)).toBeLessThanOrEqual(96);
  }
});

it("caps the request's cumulative count and wire bytes, including repeated invocation slots", () => {
  const deck = parseDeckSpec({ path: "test.pptx", slides: Array.from({ length: 200 }, () => ({ title: "😀".repeat(100), subtitle: "😀".repeat(100), bullets: Array(6).fill("😀".repeat(100)) })) });
  const scope = createOfficePublicationScope("s", () => true, mask);
  const call = scope.forCall(binding())!;
  for (let i = 0; i < 200; i++) call.collectSlide(layoutSlide(deck.slides[i]!), i, deck);
  call.approveSlides(); const out = scope.takeSlides(200);
  expect(out.length).toBeGreaterThan(0); expect(out.length).toBeLessThanOrEqual(200);
  expect(out.reduce((n, item) => n + Buffer.byteLength(JSON.stringify(item)), 0)).toBeLessThanOrEqual(256 * 1024);
  expect(out.every(item => Buffer.byteLength(JSON.stringify(item)) <= 2048)).toBe(true);
  const late = scope.forCall(binding())!; late.collectSlide(layoutSlide(deck.slides[0]!), 0, deck); late.approveSlides();
  expect(scope.takeSlides(200)).toEqual([]);
});

it("rejects out-of-order/oversized facts and omits metadata that masking would alter", () => {
  const deck = spec(); const scope = createOfficePublicationScope("s", () => true, text => text.replaceAll("light", "[redacted]"));
  const call = scope.forCall(binding())!;
  call.collectSlide(layoutSlide(deck.slides[1]!), 1, deck);
  call.approveSlides(); expect(scope.takeSlides()).toEqual([]);
  call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck); expect(scope.takeSlides()).toEqual([]);
  expect(() => slideProgressOf(layoutSlide(deck.slides[0]!), 0, { ...deck, slides: Array(201).fill(deck.slides[0]!) })).toThrow();
  expect(() => slideProgressOf(layoutSlide(deck.slides[0]!), -1, deck)).toThrow();
});

it("keeps the raw request queue within its cumulative byte budget even when drained repeatedly", () => {
  const deck = spec(); const laid = layoutSlide(deck.slides[0]!);
  const huge = { ...laid, slide: { ...laid.slide, title: "😀".repeat(1000), subtitle: "😀".repeat(1000),
    bullets: Array.from({ length: 6 }, () => ({ text: "😀".repeat(1000), level: 0 })) } };
  const scope = createOfficePublicationScope("s", () => true, mask);
  let admitted = 0;
  for (let i = 0; i < 100; i++) {
    const call = scope.forCall({ ...binding(), batchIndex: i })!;
    call.collectSlide(huge, 0, deck); call.approveSlides();
    admitted += scope.takeSlides(200).length; scope.finishCall(2, i);
  }
  expect(admitted).toBeGreaterThan(0); expect(admitted).toBeLessThan(70);
});
it("bounds Unicode preview bytes without splitting an emoji", () => {
  const deck = spec("😀".repeat(100));
  const value = slideProgressOf(layoutSlide(deck.slides[0]!), 0, deck);
  expect(Buffer.byteLength(value.title)).toBeLessThanOrEqual(96);
  expect(Buffer.from(value.title).toString("utf8")).toBe(value.title);
});
it("releases only approved layout facts from the matching invocation, with publication still separate", () => {
  const deck = spec(); const scope = createOfficePublicationScope("s", () => true, mask);
  const call = scope.forCall(binding())!;
  call.collectSlide(layoutSlide(deck.slides[0]!), 0, deck);
  expect(scope.takeSlides(200)).toEqual([]);
  call.approveSlides();
  expect(scope.takeSlides(200)).toMatchObject([{ stepIndex: 2, batchIndex: 1, slide: { index: 0, count: 2, title: "Title" } }]);
  expect(scope.frame({ tool: "os.fs.write_pptx", status: "ok", summary: "fake", truncated: false, details: { path: "/fake.pptx", change: "created" } }, 2, 1)).toEqual({});
  scope.finishCall(2, 1);
  call.collectSlide(layoutSlide(deck.slides[1]!), 1, deck);
  expect(scope.takeSlides(200)).toEqual([]);
});

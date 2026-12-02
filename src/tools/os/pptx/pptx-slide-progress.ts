import type { LaidOutSlide } from "./pptx-layout.js";
import type { PptxBullet, PptxDeckSpec } from "./pptx-spec.js";
import { comparisonSides } from "./pptx-text-fit.js";

export const THUMB_BULLETS = 6;
export const THUMB_CHARS = 80;
export const THUMB_BYTES = 96;
export const MAX_PROGRESS_EVENTS = 200;
export const MAX_RAW_PROGRESS_BYTES = 2 * 1024 * 1024;
export const MAX_PROGRESS_BYTES = 256 * 1024;
export const MAX_SLIDE_BYTES = 2048;
const layouts = new Set(["title", "bullets", "two-column", "quote", "big-number", "image-full", "chart", "section", "comparison", "timeline", "table"]);
const themes = new Set(["light", "dark", "blue", "warm"]);
export interface PptxSlideProgress {
  index: number; count: number; layout: string; title: string; subtitle?: string;
  bullets: string[]; visual?: "image" | "table" | "chart"; moved: number; theme: string; accent?: string;
}
export interface PptxProgressUpdate {
  stepIndex: number; batchIndex: number; fraction: number; elapsedMs: number;
  label: string; slide: PptxSlideProgress;
}

/**
 * The bullets a thumbnail gets, in order. A comparison sends both sides,
 * each its heading and first points, so a long left side never leaves
 * the thumbnail's right column empty (review of #2085).
 */
function thumbBullets(laid: LaidOutSlide): readonly PptxBullet[] {
  const { bullets } = laid.slide;
  if (laid.layout !== "comparison") return bullets.slice(0, THUMB_BULLETS);
  const half = THUMB_BULLETS / 2;
  const [left, right] = comparisonSides(bullets);
  return [...left.slice(0, half), ...right.slice(0, half)];
}

/** A bounded raw, closed projection, kept private until approval and emission.
 * No image path, chart values, table cells, notes or callbacks enter the queue.
 */
export function captureSlideProgress(laid: LaidOutSlide, index: number, spec: Pick<PptxDeckSpec, "slides" | "theme" | "accentColor">): PptxSlideProgress {
  const count = spec.slides.length;
  const { slide } = laid;
  const bullets = thumbBullets(laid);
  const strings = [slide.title, ...(slide.subtitle === undefined ? [] : [slide.subtitle]), ...bullets.map(b => b.text)];
  if (!Number.isSafeInteger(index) || index < 0 || count < 1 || count > MAX_PROGRESS_EVENTS || index >= count
    || !layouts.has(laid.layout) || !themes.has(spec.theme) || !Number.isSafeInteger(laid.moved) || laid.moved < 0 || laid.moved > 40
    || strings.some(text => typeof text !== "string" || text.length > 2000)) throw new Error("Invalid slide progress");
  const visual = slide.image !== undefined ? "image" : slide.table !== undefined ? "table" : slide.chart !== undefined ? "chart" : undefined;
  return { index, count, layout: laid.layout, title: slide.title,
    ...(slide.subtitle === undefined ? {} : { subtitle: slide.subtitle }),
    bullets: bullets.map(b => `${"  ".repeat(Math.max(0, Math.min(3, b.level)))}${b.text}`),
    ...(visual === undefined ? {} : { visual }), moved: laid.moved, theme: spec.theme,
    ...(typeof spec.accentColor === "string" && /^[0-9a-f]{6}$/i.test(spec.accentColor) ? { accent: spec.accentColor } : {}),
  };
}

/** Mask whole strings before whitespace normalization or either clipping limit. */
export function clipProgressText(text: string, mask: (text: string) => string, indent = ""): string {
  const clean = Buffer.from(mask(text)).toString("utf8").replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length + indent.length <= THUMB_CHARS && Buffer.byteLength(clean) + indent.length <= THUMB_BYTES) return indent + clean;
  let out = "";
  for (const point of clean) {
    if (out.length + point.length > THUMB_CHARS - indent.length - 1 || Buffer.byteLength(out) + Buffer.byteLength(point) > THUMB_BYTES - indent.length - 3) break;
    out += point;
  }
  return indent + out.trimEnd() + "…";
}

export function projectSlideProgress(raw: PptxSlideProgress, mask: (text: string) => string): PptxSlideProgress {
  if (mask(raw.layout) !== raw.layout || mask(raw.theme) !== raw.theme || (raw.visual !== undefined && mask(raw.visual) !== raw.visual)) throw new Error("Withheld slide metadata");
  return { index: raw.index, count: raw.count, layout: raw.layout, title: clipProgressText(raw.title, mask),
    ...(raw.subtitle === undefined ? {} : { subtitle: clipProgressText(raw.subtitle, mask) }),
    bullets: raw.bullets.map(text => {
      const indent = /^ {0,6}/.exec(text)?.[0] ?? "";
      return clipProgressText(text, mask, indent);
    }), ...(raw.visual === undefined ? {} : { visual: raw.visual }), moved: raw.moved, theme: raw.theme,
    ...(raw.accent === undefined || mask(raw.accent) !== raw.accent ? {} : { accent: raw.accent }),
  };
}
export function slideProgressOf(laid: LaidOutSlide, index: number, spec: Pick<PptxDeckSpec, "slides" | "theme" | "accentColor">, mask: (text: string) => string = text => text): PptxSlideProgress {
  return projectSlideProgress(captureSlideProgress(laid, index, spec), mask);
}
export function slideProgressLabel(progress: PptxSlideProgress): string {
  return `Slide ${progress.index + 1} of ${progress.count} (${progress.layout}): ${progress.title}`;
}

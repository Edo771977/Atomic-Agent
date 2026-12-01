import { BODY_BOX } from "./pptx-parts.js";
import { SLIDE_HEIGHT, type Box } from "./pptx-xml.js";

export const TIMELINE_MAX_STEPS = 6;
export const TIMELINE_LEAD_HEIGHT = 548_640;
const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
// Date continuations cannot be consumed as the separator after a shorter year
// or year-month marker. A date without a following label remains whole text.
const MARKER = `(?:\\d{4}-\\d{2}(?:-\\d{2})?(?!-\\d)|\\d{4}(?!-\\d)|[QH][1-4](?:\\s?\\d{2,4})?|${MONTH}(?:\\s\\d{1,4})?|(?:Step|Phase|Stage|Week|Day|Month|Sprint|Milestone)\\s\\d{1,3}|v\\d+(?:\\.\\d+)*)`;
const STEP = new RegExp(`^(${MARKER})\\s*[:\\-–—]\\s*(\\S[\\s\\S]*)$`, "iu");

/** Geometry shared by fitting and rendering; each retained step owns one slot. */
export function timelineGeometry(count: number, index = 0) {
  const n = Math.max(1, count);
  const lineY = BODY_BOX.y + 1_371_600;
  const slot = BODY_BOX.cx / n;
  const dot = 228_600;
  const cx = BODY_BOX.x + slot * index + slot / 2;
  const markBox: Box = { x: BODY_BOX.x + slot * index, y: lineY - 868_680, cx: slot, cy: 640_080 };
  const bodyBox: Box = { x: markBox.x + 45_720, y: lineY + 274_320, cx: slot - 91_440, cy: SLIDE_HEIGHT - lineY - 594_360 };
  return { lineY, dot, cx, markBox, bodyBox, fontPt: n > 4 ? 14 : 16 };
}

/** A step without a marker keeps its text whole. */
export function timelineStep(text: string): [string, string] {
  const m = STEP.exec(text);
  return m && m[1]!.length <= 24 ? [m[1]!.trim(), m[2]!.trim()] : ["", text];
}

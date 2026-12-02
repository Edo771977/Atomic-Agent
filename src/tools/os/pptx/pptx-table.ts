import { BODY_BOX } from "./pptx-parts.js";
import { GAP, graphicFrame, runs } from "./pptx-shapes.js";
import { wrappedLines } from "./pptx-text-measure.js";
import type { Box } from "./pptx-xml.js";

/** The built-in "Medium Style 2 - Accent 1", the table style PowerPoint and python-pptx default to. */
export const TABLE_STYLE_ID = "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}";
const ROW_HEIGHT = 370_840;
const EMU_PER_CENTIPOINT = 127;
const LINE_SPACING = 1.2;
const TABLE_CAPTION_GAP = 91_440;
export const TABLE_CAPTION_HEIGHT = 1_188_720;
const DEFAULT_HORIZONTAL_INSET = 91_440;
const DEFAULT_VERTICAL_INSET = 45_720;
const COMPACT_HORIZONTAL_INSET = 45_720;
const COMPACT_VERTICAL_INSET = 3_175;
const MIN_COMPACT_FONT_PT = 6;

export interface TableFit {
  area: Box;
  rowHeights: number[];
  fontSize: number;
  compact: boolean;
}

export function tableArea(tableLed: boolean, hasText: boolean): Box {
  if (!hasText) return BODY_BOX;
  if (tableLed) return { ...BODY_BOX, cy: BODY_BOX.cy - TABLE_CAPTION_HEIGHT - TABLE_CAPTION_GAP };
  const half = (BODY_BOX.cx - GAP) / 2;
  return { ...BODY_BOX, x: BODY_BOX.x + half + GAP, cx: half };
}

function measuredRowHeights(
  rows: readonly string[][],
  colWidth: number,
  fontSize: number,
  horizontalInset: number,
  verticalInset: number,
): number[] {
  const width = colWidth - 2 * horizontalInset;
  const lineHeight = fontSize * LINE_SPACING * EMU_PER_CENTIPOINT;
  return rows.map((row, index) => {
    // The first row can inherit a bold face from the native table style.
    const textWidth = index === 0 ? width / 1.08 : width;
    const lines = Math.max(1, ...row.map(cell => wrappedLines(cell, textWidth, fontSize / 100)));
    return Math.ceil(lines * lineHeight + 2 * verticalInset);
  });
}

/** Preserve the usual geometry when it fits. Dense tables get measured rows,
 * explicit cell padding and the largest fitting whole-point font. */
export function fitTable(rows: readonly string[][], area: Box): TableFit | undefined {
  const cols = rows[0]?.length ?? 1;
  const colWidth = Math.floor(area.cx / cols);
  const preferredPt = rows.length > 12 || cols > 6 ? 12 : 16;
  const usualHeight = Math.min(Math.floor(area.cy), ROW_HEIGHT * rows.length);
  const evenHeight = Math.floor(usualHeight / rows.length);
  const remainder = usualHeight % rows.length;
  const rowHeights = rows.map((_, index) => evenHeight + (index < remainder ? 1 : 0));
  const required = measuredRowHeights(rows, colWidth, preferredPt * 100, DEFAULT_HORIZONTAL_INSET, DEFAULT_VERTICAL_INSET);
  if (required.every((height, index) => height <= rowHeights[index]!)) {
    return { area, rowHeights, fontSize: preferredPt * 100, compact: false };
  }

  let low = MIN_COMPACT_FONT_PT;
  let high = preferredPt;
  let best: TableFit | undefined;
  while (low <= high) {
    const pt = Math.floor((low + high) / 2);
    const fontSize = pt * 100;
    const heights = measuredRowHeights(rows, colWidth, fontSize, COMPACT_HORIZONTAL_INSET, COMPACT_VERTICAL_INSET);
    if (heights.reduce((total, height) => total + height, 0) <= area.cy) {
      best = { area, rowHeights: heights, fontSize, compact: true };
      low = pt + 1;
    } else {
      high = pt - 1;
    }
  }
  return best;
}

/**
 * A native table (`a:tbl`), header row first, in the deck's default
 * table style, so PowerPoint's table tools work on it. The measured row
 * extents add up to the frame height.
 */
export function tableShape(rows: readonly string[][], fit: TableFit): string {
  const { area, rowHeights, fontSize, compact } = fit;
  const cols = rows[0]?.length ?? 1;
  const colWidth = Math.floor(area.cx / cols);
  const bodyPr = compact ? '<a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"/>' : "<a:bodyPr/>";
  const paragraphPr = compact
    ? `<a:pPr><a:lnSpc><a:spcPts val="${fontSize * LINE_SPACING}"/></a:lnSpc><a:defRPr sz="${fontSize}"/></a:pPr>`
    : "";
  const cellPr = compact
    ? `<a:tcPr marL="${COMPACT_HORIZONTAL_INSET}" marR="${COMPACT_HORIZONTAL_INSET}" marT="${COMPACT_VERTICAL_INSET}" marB="${COMPACT_VERTICAL_INSET}"/>`
    : "<a:tcPr/>";
  const grid = Array.from({ length: cols }, () => `<a:gridCol w="${colWidth}"/>`).join("");
  const body = rows
    .map((row, index) => {
      const cells = row
        .map((value) => {
          const text =
            value.length === 0
              ? `<a:endParaRPr lang="en-US" sz="${fontSize}"/>`
              : runs(value, ` sz="${fontSize}"`);
          return `<a:tc><a:txBody>${bodyPr}<a:lstStyle/><a:p>${paragraphPr}${text}</a:p></a:txBody>${cellPr}</a:tc>`;
        })
        .join("");
      return `<a:tr h="${rowHeights[index]}">${cells}</a:tr>`;
    })
    .join("");
  const box: Box = { ...area, cy: rowHeights.reduce((total, height) => total + height, 0) };
  return graphicFrame(
    6,
    "Table 5",
    box,
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">' +
      `<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>${TABLE_STYLE_ID}</a:tableStyleId></a:tblPr>` +
      `<a:tblGrid>${grid}</a:tblGrid>${body}</a:tbl>` +
      "</a:graphicData></a:graphic>",
  );
}

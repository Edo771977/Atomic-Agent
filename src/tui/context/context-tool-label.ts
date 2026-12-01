import stringWidth from "string-width";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** One indented tool label, cut on grapheme boundaries and padded in cells. */
export function contextToolLabel(label: string, columns: number): string {
  const text = `       ${label}`;
  let visible = text;
  if (stringWidth(text) > columns - 1) {
    visible = "";
    let used = 0;
    for (const { segment } of graphemes.segment(text)) {
      const width = stringWidth(segment);
      if (used + width > columns - 2) break;
      visible += segment;
      used += width;
    }
    visible += "…";
  }
  return visible + " ".repeat(Math.max(0, columns - stringWidth(visible)));
}

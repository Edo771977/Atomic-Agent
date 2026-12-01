import type { PptxSlideSpec } from "./pptx-spec.js";

export const MAX_DECK_TEXT_BYTES = 8 * 1024 * 1024;
export const MAX_DECK_IMAGE_BYTES = 32 * 1024 * 1024;
export const MAX_PPTX_PART_BYTES = 8 * 1024 * 1024;
export const MAX_PPTX_PACKAGE_BYTES = 64 * 1024 * 1024;
export const MAX_PPTX_PARTS = 4_096;
export const MAX_NOTES_CHARS = 20_000;
export const MAX_NOTES_PARAGRAPHS = 1_000;

/** Charge incrementally; never serialize a whole model-supplied object to count it. */
export class PptxTextBudget {
  private bytes = 0;

  addText(text: string | undefined): void {
    if (text === undefined) return;
    // UTF-8 needs at least one byte per UTF-16 code unit. Refuse huge
    // chart labels before walking their bytes (the shared chart parser has no text cap).
    if (text.length > MAX_DECK_TEXT_BYTES - this.bytes) this.exceeded();
    this.bytes += Buffer.byteLength(text);
    if (this.bytes > MAX_DECK_TEXT_BYTES) this.exceeded();
  }

  addSlide(slide: PptxSlideSpec): void {
    for (const text of [slide.title, slide.subtitle, slide.image, slide.notes]) this.addText(text);
    for (const bullet of slide.bullets) this.addText(bullet.text);
    for (const row of slide.table ?? []) for (const cell of row) this.addText(cell);
    if (slide.chart !== undefined) {
      this.addText(slide.chart.title);
      for (const category of slide.chart.categories) this.addText(category);
      for (const series of slide.chart.series) {
        this.addText(series.name);
        this.bytes += series.values.length * 24; // Bounded numeric cells also cost workbook/XML work.
        if (this.bytes > MAX_DECK_TEXT_BYTES) this.exceeded();
      }
    }
  }

  private exceeded(): never {
    throw new Error("os.fs.write_pptx: deck text exceeds the 8 MiB byte budget; split the deck");
  }
}

export function checkNotesBudget(notes: string | undefined): void {
  if (notes === undefined) return;
  if (notes.length > MAX_NOTES_CHARS) {
    throw new Error(`os.fs.write_pptx: notes after layout exceed ${MAX_NOTES_CHARS} characters; split the slide`);
  }
  let paragraphs = 1;
  for (const character of notes) {
    if (character === "\n" && ++paragraphs > MAX_NOTES_PARAGRAPHS) {
      throw new Error(`os.fs.write_pptx: notes exceed ${MAX_NOTES_PARAGRAPHS} paragraphs; split the slide`);
    }
  }
}

/** Bound the expanded XML and media, not just the highly compressible ZIP. */
export function pptxPartWriter(write: (path: string, data: string | Buffer) => void) {
  const sizes = new Map<string, number>();
  let total = 0;
  return (path: string, data: string | Buffer): void => {
    const bytes = typeof data === "string" ? Buffer.byteLength(data) : data.length;
    if (bytes > MAX_PPTX_PART_BYTES && !path.startsWith("ppt/media/")) {
      throw new Error("os.fs.write_pptx: XML/workbook part exceeds the 8 MiB byte budget");
    }
    total += bytes - (sizes.get(path) ?? 0);
    sizes.set(path, bytes);
    if (sizes.size > MAX_PPTX_PARTS || total > MAX_PPTX_PACKAGE_BYTES) {
      throw new Error("os.fs.write_pptx: expanded package exceeds the part/64 MiB byte budget");
    }
    write(path, data);
  };
}

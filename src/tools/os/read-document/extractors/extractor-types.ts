/**
 * Shared contract for every document extractor. A concrete extractor reads
 * a buffer, produces plain text with optional lightweight structure
 * markers (headings, page separators) and a metadata bag. The dispatcher
 * (`read-document.ts`) owns the file I/O and user-facing parameters; this
 * keeps extractors pure and easy to test.
 */

/**
 * The closed set of formats the dispatcher accepts, as a value so that the
 * runtime validator, the error message that lists the valid overrides and
 * the prompt-side arg schemas can all be derived from one declaration
 * instead of three hand-maintained copies that drift (issue #113).
 */
export const DOCUMENT_FORMATS = [
  "pdf",
  "docx",
  "doc",
  "xlsx",
  "rtf",
  "odt",
  "pptx",
  "ods",
  "odp",
  "epub",
  "html",
  "eml",
  "mbox",
  "msg",
  "plain",
] as const;

export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number];

export const DEFAULT_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export interface ExtractorInput {
  data: Buffer;
  /** Worker-local progress only, never sent across the thread boundary. */
  onExcerpt?: (text: string) => void;
  /** Original file path, purely informational (used in warnings/errors). */
  sourcePath: string;
  /** Output limit requested by the caller, before the dispatcher applies the exact UTF-8 cap. */
  maxBytes?: number;
  /** Page/slide lower bound, 1-indexed. Extractors that ignore pagination may skip this. */
  pagesFrom?: number;
  /** Page/slide upper bound, 1-indexed, inclusive. */
  pagesTo?: number;
  /** Hard cap on pages/slides after pagesFrom/pagesTo clipping. */
  maxPages?: number;
  /** Explicit list of sheets (names or 1-indexed positions) for xlsx. */
  sheets?: readonly (string | number)[];
  /** Insert `--- page N ---` / `--- slide N ---` dividers. Default true. */
  pageSeparators?: boolean;
  /** Render rich structure (headings, tables) as light markdown. Default true. */
  includeTables?: boolean;
}

export interface ExtractResult {
  format: DocumentFormat;
  text: string;
  /** The extractor returned a prefix because it reached an input or output budget. */
  truncated?: boolean;
  /** Text omitted by a fixed reader limit, reported only on the local wire. */
  textOmitted?: boolean;
  /** A container's output budget, distinct from fixed extraction limits. */
  byteLimited?: boolean;
  /** Larger output limit suggested by the dispatcher, retained with cached text. */
  retryMaxBytes?: number;
  /** Total pages/slides/sheets in the source, regardless of extraction range. */
  pageCount?: number;
  sheetCount?: number;
  slideCount?: number;
  /** Which 1-indexed pages/slides/sheets actually made it into `text`. */
  pagesExtracted?: number[];
  /**
   * PDF only: whether the extracted pages carry a text layer. Set so the
   * model can tell a scanned PDF from a blank one (ATO-681).
   */
  textLayer?: TextLayerInfo;
  warnings: string[];
}

export interface TextLayerInfo {
  status: "ok" | "partial" | "scanned";
  pagesChecked: number;
  /** 1-indexed pages with no / near-no text layer. */
  pagesWithoutText: number[];
  ocrNeeded: boolean;
  /** Id of the OCR engine that filled missing pages, when one ran. */
  ocrEngine?: string;
}

export type Extractor = (input: ExtractorInput) => Promise<ExtractResult>;

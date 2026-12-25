import Module from "node:module";

import type { Extractor, ExtractResult } from "./extractor-types.js";
import { assessAndOcr, type OcrEngine } from "./ocr-engine.js";
import { renderPdfPages, type PageText } from "./scan-detection.js";
import {
  assembleStreamOrder,
  layoutPageText,
  type PdfTextItem,
} from "./pdf-layout.js";

/**
 * Text-only PDF extractor backed by pdfjs-dist (Mozilla's library).
 *
 * PDF.js runs in the calling isolate (document worker or verification child).
 *
 * We deliberately skip font rendering and graphics — text is what the LLM
 * needs. Pages without a text layer (scans, photos) are detected and
 * reported via `textLayer` plus a plain notice with next steps (ATO-681);
 * recognising them is the job of an optional `OcrEngine`, none ships yet.
 */
export interface PdfExtractorOptions {
  /** Optional OCR engine for pages without a text layer. Default: none. */
  ocrEngine?: OcrEngine;
  /** Languages passed to the engine. Default `["rus", "eng"]`. */
  ocrLanguages?: readonly string[];
}

export function createPdfExtractor(
  options: PdfExtractorOptions = {},
): Extractor {
  return async (input) => {
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({
      data: new Uint8Array(input.data),
      // Nobody calls disable-font-face in Node; pdfjs handles the missing
      // DOM gracefully. We DO disable the worker to keep things single-thread.
      disableFontFace: true,
      useSystemFonts: false,
      isEvalSupported: false,
      // 0 = ERRORS only. Suppresses the cosmetic "standardFontDataUrl not
      // provided" warning — we don't render fonts, just extract glyph runs.
      // Note this only governs per-document warnings; import-time warnings
      // are handled by `withQuietCanvasResolution` below.
      verbosity: 0,
    }).promise;

    const warnings: string[] = [];
    const totalPages = doc.numPages;
    const { start, end } = clampPageRange(totalPages, input);
    const maxPages = input.maxPages ?? totalPages;
    const separators = input.pageSeparators !== false;

    const pages: PageText[] = [];
    let excerpt = "";

    for (let pageNum = start; pageNum <= end; pageNum++) {
      if (pages.length >= maxPages) break;
      try {
        const page = await doc.getPage(pageNum);
        const content = await page.getTextContent();
        pages.push({
          page: pageNum,
          text: pageText(
            content.items as PdfTextItem[],
            input.includeTables !== false,
          ),
        });
      } catch (err) {
        warnings.push(
          `page ${pageNum}: failed to extract (${pdfDiagnostic(err)})`,
        );
        continue;
      }
      // Keep progress bounded even for a single page with millions of glyphs.
      if (input.onExcerpt && excerpt.length < 16_384) {
        const text = pages[pages.length - 1]!.text;
        const chunk = separators ? `--- page ${pageNum} ---\n${text}` : text;
        if (chunk) {
          excerpt = (excerpt ? excerpt + "\n\n" + chunk : chunk).slice(0, 16_384);
          input.onExcerpt(excerpt);
        }
      }
    }

    // Free worker-side state. pdfjs-dist >= 4 supports doc.destroy().
    try {
      await doc.destroy();
    } catch {
      // Best-effort cleanup; never fail the tool over a destroy error.
    }

    const { assessment, ocrEngineId } = await assessAndOcr(
      pages,
      input,
      warnings,
      options.ocrEngine,
      options.ocrLanguages,
    );

    const { text, notice } = renderPdfPages(pages, assessment, separators);
    if (notice) warnings.push(notice);

    const result: ExtractResult = {
      format: "pdf",
      text,
      pageCount: totalPages,
      pagesExtracted: pages.map((p) => p.page),
      warnings,
      textLayer: {
        ...assessment,
        ...(ocrEngineId ? { ocrEngine: ocrEngineId } : {}),
      },
    };
    return result;
  };
}

// Only fixed PDF.js diagnostics may cross the worker boundary. Other
// messages can interpolate file contents, object names or internal paths.
const safeDiagnostics = new Set([
  "The PDF file is empty, i.e. its size is zero bytes.",
  "Invalid PDF structure.",
  "Invalid Root reference.",
  "Invalid XRef structure.",
  "No password given",
  "Incorrect Password",
  "Page dictionary kid reference points to wrong type of object.",
  "Invalid page request.",
  "Page tree contains circular reference.",
  "PDF reader unavailable.",
]);

export function pdfDiagnostic(error: unknown): string {
  return error instanceof Error && safeDiagnostics.has(error.message)
    ? error.message : "The PDF could not be read.";
}

export const pdfExtractor: Extractor = createPdfExtractor();

/**
 * Page text in reading order (columns, table rows, paragraphs) from the
 * run coordinates; see `pdf-layout.ts`. A layout bug must never cost the
 * user the page, so any throw falls back to plain stream order.
 */
function pageText(items: PdfTextItem[], tables: boolean): string {
  try {
    return layoutPageText(items, { tables });
  } catch {
    return assembleStreamOrder(items);
  }
}

function clampPageRange(
  total: number,
  input: Extractor extends (i: infer I) => unknown ? I : never,
): { start: number; end: number } {
  const from = input.pagesFrom ?? 1;
  const to = input.pagesTo ?? total;
  return {
    start: Math.max(1, Math.min(from, total)),
    end: Math.max(1, Math.min(to, total)),
  };
}

/**
 * Dynamic import is intentional: pdfjs-dist is ~1.8 MB and has top-level
 * side effects (globalThis patching). Only load it when we actually need
 * to parse a PDF. Cached in module scope after first call.
 *
 * pdfjs v4 legacy spins up an in-process "fake worker" by doing
 * `await import(GlobalWorkerOptions.workerSrc || "./pdf.worker.mjs")`.
 * That fails in two ways depending on the runtime:
 *
 *   - In Node SEA, dynamic `import()` of arbitrary `file://` URLs is not
 *     supported by the SEA loader (it can only resolve specifiers bundled
 *     into the blob), so even pinning `workerSrc` to a sidecar file path
 *     errors with `No such built-in module: file:///...`.
 *   - In dev, the relative `./pdf.worker.mjs` resolves against pdfjs's own
 *     module URL, which is also not a static specifier.
 *
 * pdfjs has a documented escape hatch: before the dynamic import it checks
 * `globalThis.pdfjsWorker?.WorkerMessageHandler`. If present, it uses that
 * handler directly. We pre-load the worker module via a *string-literal*
 * dynamic import — esbuild bundles it into the SEA blob, and Node's own
 * resolver handles it from `node_modules` in dev — and stash the namespace
 * on `globalThis.pdfjsWorker`, which works identically in both runtimes.
 */
let pdfJsPromise:
  Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | undefined;
function loadPdfJs(): Promise<
  typeof import("pdfjs-dist/legacy/build/pdf.mjs")
> {
  // Memoize the *promise*, not the resolved module. Two concurrent
  // read_document calls must share one import — otherwise both could enter
  // the canvas shim below and the second would restore `Module._load` while
  // the first is still importing.
  pdfJsPromise ??= (async () => {
    const mod = await withQuietCanvasResolution(
      () => import("pdfjs-dist/legacy/build/pdf.mjs"),
    );
    await ensurePdfWorkerOnMainThread();
    return mod;
  })();
  return pdfJsPromise;
}

// PDF.js probes canvas during import, before verbosity takes effect. Loading
// the optional native addon in successive workers can crash the Windows
// process. Supply only the text reader's stand-ins, even on a full install.
async function withQuietCanvasResolution<T>(
  load: () => Promise<T>,
): Promise<T> {
  const nodeModule = Module as unknown as {
    _load?: (...args: unknown[]) => unknown;
  };
  const originalLoad = nodeModule._load;
  if (typeof originalLoad !== "function") throw new Error("PDF reader unavailable.");

  nodeModule._load = function patchedLoad(...args: unknown[]) {
    if (args[0] === CANVAS_PACKAGE) return CANVAS_STUB;
    return originalLoad.apply(this, args);
  };
  try {
    return await load();
  } finally {
    nodeModule._load = originalLoad;
  }
}

const CANVAS_PACKAGE = "@napi-rs/canvas";

/**
 * Minimal stand-ins for the three constructors pdfjs copies onto `globalThis`.
 * Text extraction never instantiates them — pdfjs only reaches for them on
 * rendering paths we do not use. They exist so the polyfill block finds
 * something and stays quiet.
 */
const CANVAS_STUB = {
  DOMMatrix: class DOMMatrixStub {},
  ImageData: class ImageDataStub {},
  Path2D: class Path2DStub {},
};

// pdfjs-dist does not ship `.d.ts` declarations for the worker entry point
// (only the main `pdf.mjs` is typed). At runtime the module exports
// `WorkerMessageHandler` as a named export — that is the only shape pdfjs
// requires on `globalThis.pdfjsWorker`.
interface PdfWorkerModule {
  WorkerMessageHandler: unknown;
}
interface PdfWorkerGlobal {
  pdfjsWorker?: PdfWorkerModule;
}

async function ensurePdfWorkerOnMainThread(): Promise<void> {
  const slot = globalThis as unknown as PdfWorkerGlobal;
  if (slot.pdfjsWorker?.WorkerMessageHandler) return;
  const workerModule =
    (await import("pdfjs-dist/legacy/build/pdf.worker.mjs")) as PdfWorkerModule;
  slot.pdfjsWorker = workerModule;
}

import { hash } from "node:crypto";
import { digest, DocumentPositions, locate, OMITTED_TEXT_NOTICE, safeBoundary } from "./document-position.js";
import { knownSecretsFromEnv, maskSecrets } from "../../../error-reporting/secret-detector.js";
import { processSecrets } from "../../../error-reporting/process-secrets.js";
import type { Stats } from "node:fs";
import { open, stat } from "node:fs/promises";
import { extname } from "node:path";

import { compressToolResult } from "../../../compressor/result-compressor.js";
import { resolveUserPath } from "../expand-home.js";
import type { ToolDefinition } from "../../tool-registry.js";
import { DocumentExtraction, isWorkerFormat, InterruptedRead, interruptible } from "./document-extraction.js";
import { DEFAULT_DOCUMENT_MAX_BYTES, DOCUMENT_FORMATS } from "./extractors/extractor-types.js";
import type {
  DocumentFormat,
  ExtractResult,
  Extractor,
  ExtractorInput,
} from "./extractors/extractor-types.js";

const DEFAULT_MAX_PAGES = 50;
const MAX_MSG_INPUT_BYTES = 32 * 1024 * 1024;

export interface ReadDocumentOptions {
  extraction?: DocumentExtraction;
  /**
   * Test-seam: inject a bag of extractors so unit tests can drive the
   * dispatcher in isolation, without the heavy PDF/OOXML libraries.
   */
  extractors?: Partial<Record<DocumentFormat, Extractor>>;
  /** Lower the input cap for Outlook messages. */
  maxMsgInputBytes?: number;
}

interface ReadArgs {
  info: Stats;
  path: string;
  absolute: string;
  format: DocumentFormat;
  maxBytes: number;
  maxPages?: number;
  pagesFrom?: number;
  pagesTo?: number;
  sheets?: readonly (string | number)[];
  pageSeparators: boolean;
  includeTables: boolean;
}

export function buildOsFsReadDocumentTool(
  options: ReadDocumentOptions = {},
): ToolDefinition {
  const extraction = options.extraction ?? new DocumentExtraction();
  const sessions = new WeakMap<object, DocumentPositions>();
  return {
    name: "os.fs.read_document",
    description:
      "Extract plain text (with light structure markers) from PDF, DOCX, DOC (legacy), XLSX, RTF, ODT, PPTX, ODS, ODP, EPUB, HTML (as markdown), email (.eml, .mbox, Outlook .msg up to 32 MiB) and plain-text files. NOT for source code — read code with os.fs.read, which pages with offset/limit. Auto-detects format by extension; override with `format`, one of: pdf, docx, doc, xlsx, rtf, odt, pptx, ods, odp, epub, html, eml, mbox, msg, plain. pagesFrom/pagesTo/maxPages page through PDF pages, slides, EPUB chapters and mbox messages. For EML, pagesFrom/pagesTo select displayed MIME body parts. An attachment warning can give a pagesFrom value for the remaining listing. Resume with offset in Unicode code points of the masked selection. Read-only, no approval required.",
    readonly: true,
    async run(rawArgs, ctx) {
      const { signal } = ctx;
      const offset = rawArgs.offset === undefined ? 0 : rawArgs.offset;
      if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) {
        throw new Error("os.fs.read_document: offset must be a non-negative safe integer.");
      }
      const scope = ctx.documentScope ?? ctx;
      const positions = sessions.get(scope) ?? new DocumentPositions();
      sessions.set(scope, positions);
      const mask = (value: string) => {
        const protectedText = maskSecrets(value, [...knownSecretsFromEnv(), ...processSecrets()]);
        return ctx.maskToolOutput?.(protectedText) ?? protectedText;
      };
      const maskVersion = () => digest([ctx.documentMaskVersion?.(), knownSecretsFromEnv(), processSecrets()]);
      const rules = maskVersion();
      let key = "";
      let version = "";
      let cached: ExtractResult | undefined;
      let previous: string | undefined;
      let args: ReadArgs;
      let result: ExtractResult;
      try {
        args = await interruptible(signal, () => parseArgs(rawArgs, ctx.workingDir));
        const { format, absolute, maxBytes, pagesFrom, pagesTo, maxPages, sheets, pageSeparators, includeTables } = args;
        const msg = format === "msg" || extname(absolute).toLowerCase() === ".msg";
        // Retain independent evidence for each selection within the same 16-entry budget.
        key = digest([ctx.sessionId, ctx.sessionBirthId, absolute, format, maxBytes, pagesFrom, pagesTo,
          maxPages ?? DEFAULT_MAX_PAGES, sheets, pageSeparators, includeTables]);
        previous = positions.version(key);
        const load = async (stop: AbortSignal): Promise<ExtractorInput> => {
          const data = await readCheckedFile(absolute, stop, args.info,
            msg ? Math.min(options.maxMsgInputBytes ?? MAX_MSG_INPUT_BYTES, MAX_MSG_INPUT_BYTES) : undefined);
          const input = { data, sourcePath: absolute, maxBytes, pagesFrom, pagesTo,
            maxPages: maxPages ?? DEFAULT_MAX_PAGES, sheets, pageSeparators, includeTables };
          const { dev, ino, birthtimeMs } = args.info;
          version = digest([key, dev, ino, birthtimeMs, hash("sha256", data), rules]);
          if (offset > 0 && previous && previous !== version) {
            throw new InterruptedRead("Document, options or masking changed. Restart from the beginning without offset.");
          }
          if (offset > 0 && previous) cached = positions.cached(version);
          return input;
        };
        const injected = options.extractors?.[format];
        if (injected) {
          const input = await interruptible(signal, () => load(signal));
          result = cached ?? await injected(input);
        } else if (isWorkerFormat(format)) {
          result = await extraction.read(format, signal, load, () => cached);
        } else {
          const { plainTextExtractor } = await import("./extractors/plain-text-extractor.js");
          const input = await interruptible(signal, () => load(signal));
          result = cached ?? await plainTextExtractor(input);
        }
        signal.throwIfAborted();
      } catch (error) {
        const aborted = signal.aborted || (error instanceof Error && error.name === "AbortError");
        if (!aborted && offset > 0 && (error as NodeJS.ErrnoException)?.code === "ENOENT") {
          throw new Error("Document no longer available. Ask the user to locate it and restart without offset.");
        }
        if (!aborted && !(error instanceof InterruptedRead)) throw error;
        return compressToolResult({
          tool: "os.fs.read_document", status: "error", details: {},
          output: aborted ? "The operation was aborted" : (error as InterruptedRead).message,
        });
      }

      const local = ctx.modelMode !== "cloud";
      if (rules !== maskVersion()) throw new Error("Masking changed. Restart without offset.");
      if (!cached) {
        const { text, bytesTruncated } = capText(result.text, args.maxBytes, mask);
        // The dispatcher knows the exact size before masking. Container readers
        // may instead have stopped inside their own output budget.
        const retryMaxBytes = bytesTruncated ? Buffer.byteLength(result.text)
          : result.byteLimited ? Math.max(DEFAULT_DOCUMENT_MAX_BYTES, args.maxBytes * 2) : undefined;
        result = { ...result, text: mask(text), warnings: result.warnings.map(mask),
          ...(retryMaxBytes && { retryMaxBytes }), truncated: bytesTruncated || result.truncated === true };
      }
      positions.remember(key, version, result);
      const { start, points } = locate(result.text, offset);
      const notice = offset > 0 && !previous ? "[Continuity unverified. Check the source.]\n" : "";
      const truncated = result.truncated === true || result.textOmitted === true;
      const omitted = !local && result.textOmitted === true;
      if (offset > 0 && start === result.text.length && !omitted && !(local && truncated)) {
        return compressToolResult({ tool: "os.fs.read_document", status: "ok",
          output: notice + "End of extracted text (" + points + " Unicode code points)." });
      }
      const remaining = result.text.slice(start);
      const stop = local && remaining.length > 8000 ? safeBoundary(remaining, 8000) : remaining.length;
      const text = notice + remaining.slice(0, stop) + (omitted ? OMITTED_TEXT_NOTICE : "");
      const details: Record<string, unknown> = {
        path: mask(args.absolute),
        offset: points,
        ...(notice ? { notice } : {}),
        ...(stop < remaining.length ? { moreText: true } : {}),
        ...(mask(args.path) !== args.path || args.sheets?.some(s => typeof s === "string" && mask(s) !== s)
          ? { privateArgs: true } : {}),
        format: result.format,
        ...(omitted && { textOmitted: true }),
        truncated,
        ...(local && result.retryMaxBytes && { retryMaxBytes: result.retryMaxBytes }),
        warnings: result.warnings,
      };
      if (result.pageCount !== undefined) details.pageCount = result.pageCount;
      if (result.sheetCount !== undefined)
        details.sheetCount = result.sheetCount;
      if (result.slideCount !== undefined)
        details.slideCount = result.slideCount;
      if (result.pagesExtracted !== undefined) {
        details.pagesExtracted = result.pagesExtracted;
      }
      if (result.textLayer !== undefined) details.textLayer = result.textLayer;

      // Preserve source whitespace until the batch share is known.
      if (local && ctx.documentScope) {
        return { tool: "os.fs.read_document", status: "ok", summary: text, details, truncated: false };
      }
      return compressToolResult(
        {
          tool: "os.fs.read_document",
          status: "ok",
          output: text,
          details,
        },
        { maxSummaryLength: args.maxBytes, maxTailLines: local ? Infinity : 5000 },
      );
    },
  };
}

async function readCheckedFile(path: string, signal: AbortSignal, original?: Stats, maxBytes?: number): Promise<Buffer> {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error(`os.fs.read_document: ${path} is not a regular file`);
    // Both attempts must open the file admitted by parseArgs,
    // even if a link or a parent directory was replaced while queued.
    if (original && (info.dev !== original.dev || info.ino !== original.ino || info.size !== original.size)) {
      throw new InterruptedRead("Document changed during reading. Please retry.");
    }
    if (maxBytes === undefined) return await file.readFile({ signal });
    const tooLarge = () => new Error(`os.fs.read_document: Outlook .msg input exceeds ${maxBytes} bytes`);
    if (info.size > maxBytes) throw tooLarge();
    // Leave one byte to detect growth on the same open handle. Never
    // allocate more than the allowed size and that sentinel.
    const data = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < data.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (bytesRead === 0) return data.subarray(0, offset);
      offset += bytesRead;
    }
    signal.throwIfAborted();
    if ((await file.read(Buffer.alloc(1), 0, 1, offset)).bytesRead === 0) return data;
    if (offset === maxBytes) throw tooLarge();
    throw new Error("os.fs.read_document: Outlook .msg changed during the read; try again");
  } finally {
    await file.close();
  }
}

async function parseArgs(
  rawArgs: Record<string, unknown>,
  workingDir: string,
): Promise<ReadArgs> {
  const path = rawArgs.path;
  if (typeof path !== "string" || path.length === 0) {
    throw new Error("os.fs.read_document: `path` must be a non-empty string");
  }
  const absolute = resolveUserPath(path, workingDir);
  const info = await stat(absolute);
  if (!info.isFile()) {
    throw new Error(`os.fs.read_document: ${absolute} is not a regular file`);
  }

  const format = detectFormat(absolute, rawArgs.format);

  const maxBytes = parsePositiveInt(
    rawArgs.maxBytes,
    DEFAULT_DOCUMENT_MAX_BYTES,
    "maxBytes",
  );
  const maxPages = parseOptionalPositiveInt(rawArgs.maxPages, "maxPages");
  const pagesFrom = parseOptionalPositiveInt(rawArgs.pagesFrom, "pagesFrom");
  const pagesTo = parseOptionalPositiveInt(rawArgs.pagesTo, "pagesTo");
  if (pagesFrom !== undefined && pagesTo !== undefined && pagesFrom > pagesTo) {
    throw new Error("os.fs.read_document: pagesFrom must be <= pagesTo");
  }

  const sheets = parseSheetsArg(rawArgs.sheets);
  const pageSeparators = rawArgs.pageSeparators !== false;
  const includeTables = rawArgs.includeTables !== false;

  return {
    info,
    path,
    absolute,
    format,
    maxBytes,
    maxPages,
    pagesFrom,
    pagesTo,
    sheets,
    pageSeparators,
    includeTables,
  };
}

function parsePositiveInt(
  raw: unknown,
  fallback: number,
  field: string,
): number {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(
      `os.fs.read_document: \`${field}\` must be a positive number`,
    );
  }
  return Math.floor(raw);
}

function parseOptionalPositiveInt(
  raw: unknown,
  field: string,
): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(
      `os.fs.read_document: \`${field}\` must be a positive number`,
    );
  }
  return Math.floor(raw);
}

function parseSheetsArg(
  raw: unknown,
): readonly (string | number)[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error(
      "os.fs.read_document: `sheets` must be an array of strings or 1-indexed numbers",
    );
  }
  const out: (string | number)[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" && entry.length > 0) {
      out.push(entry);
    } else if (
      typeof entry === "number" &&
      Number.isFinite(entry) &&
      entry >= 1
    ) {
      out.push(Math.floor(entry));
    } else {
      throw new Error(
        `os.fs.read_document: invalid sheet identifier ${JSON.stringify(entry)}`,
      );
    }
  }
  return out;
}

/**
 * Extensions that are almost certainly source code or configuration — both
 * line-oriented, both better served by `os.fs.read` (offset/limit
 * pagination, `lineNumbers`, no document extractor in the way), so they are
 * deliberately NOT mapped to `plain`. The set exists only so the rejection
 * can say which tool to reach for next — without that, models retry
 * `read_document` with an invented `format: "text"` and burn another step
 * before discovering `os.fs.read` (issue #113).
 *
 * Deliberately absent: delimited data (`csv`, `tsv`) and markup (`html`,
 * `xml`, `md`, `log`, `json`, `yaml`) — those route to `plain` in the switch
 * below, and a set entry here would make the error message assert a
 * classification the switch contradicts.
 *
 * `env` only fires for the `name.env` shape: `extname("/x/.env")` is `""`,
 * so a bare dotfile lands on the extensionless `case ""` arm and extracts as
 * `plain`. That asymmetry is inherited from `extname`, not introduced here.
 */
const SOURCE_LIKE_EXTENSIONS: ReadonlySet<string> = new Set([
  "bash",
  "c",
  "cc",
  "cfg",
  "cjs",
  "clj",
  "conf",
  "cpp",
  "cs",
  "css",
  "cxx",
  "dart",
  "env",
  "erl",
  "ex",
  "exs",
  "fish",
  "go",
  "gradle",
  "h",
  "hh",
  "hpp",
  "hs",
  "ini",
  "ipynb",
  "java",
  "js",
  "jsonc",
  "jsx",
  "kt",
  "kts",
  "less",
  "lua",
  "m",
  "mjs",
  "mm",
  "php",
  "pl",
  "pm",
  "properties",
  "proto",
  "ps1",
  "py",
  "pyi",
  "r",
  "rb",
  "rs",
  "sass",
  "scala",
  "scss",
  "sh",
  "sql",
  "svelte",
  "swift",
  "tf",
  "toml",
  "ts",
  "tsx",
  "vue",
  "zsh",
]);

/**
 * Resolve extension → canonical format. `.html/.htm/.xhtml` go to the HTML
 * extractor (rendered as markdown; pass `format: "plain"` for raw markup).
 * `.xml/.json/.csv/.tsv` still fall through to `plain` — it's the safest
 * default until we need format-specific pretty-printing for them.
 */
function detectFormat(absolute: string, override: unknown): DocumentFormat {
  if (typeof override === "string" && override.length > 0) {
    const norm = override.toLowerCase();
    if (isKnownFormat(norm)) return norm;
    // Naming the accepted set here matters as much as it does in the
    // extension branches below: a model that guesses `format: "text"`
    // preemptively never sees the detectFormat hint, and a bare "unknown
    // format override" leaves it with nowhere to go (issue #113).
    throw new Error(
      `os.fs.read_document: unknown format override ${JSON.stringify(override)} — expected one of ${DOCUMENT_FORMATS.join(", ")}; for source or text files use os.fs.read`,
    );
  }
  const ext = extname(absolute).toLowerCase().replace(/^\./, "");
  switch (ext) {
    case "pdf":
      return "pdf";
    case "docx":
      return "docx";
    case "doc":
      return "doc";
    case "xlsx":
      return "xlsx";
    case "rtf":
      return "rtf";
    case "odt":
      return "odt";
    case "pptx":
      return "pptx";
    case "ods":
      return "ods";
    case "odp":
      return "odp";
    case "epub":
      return "epub";
    case "html":
    case "htm":
    case "xhtml":
      return "html";
    case "eml":
      return "eml";
    case "mbox":
      return "mbox";
    case "msg":
      return "msg";
    case "":
    case "txt":
    case "md":
    case "log":
    case "csv":
    case "tsv":
    case "json":
    case "xml":
    case "yaml":
    case "yml":
      return "plain";
    default:
      // Two shapes on purpose: for a source-like extension the answer is
      // almost always "wrong tool", so name os.fs.read first and mention the
      // override second; for anything else the extension carries no signal,
      // so offer both. Either way the message spells out the accepted value
      // `format: "plain"` — the bare word `format` invited `format: "text"`,
      // which is not a known format and costs another failed step.
      throw new Error(
        SOURCE_LIKE_EXTENSIONS.has(ext)
          ? `os.fs.read_document: ".${ext}" is a source or config file — use os.fs.read instead; if you intended document extraction, retry with \`format: "plain"\``
          : `os.fs.read_document: unsupported extension ".${ext}" — use os.fs.read for source or text files, or retry with an explicit format (e.g. \`format: "plain"\`)`,
      );
  }
}

function isKnownFormat(value: string): value is DocumentFormat {
  return (DOCUMENT_FORMATS as readonly string[]).includes(value);
}

function capText(
  text: string,
  maxBytes: number,
  mask?: (text: string) => string,
): { text: string; bytesTruncated: boolean } {
  const buf = Buffer.from(text, "utf8");
  if (buf.byteLength <= maxBytes) {
    return { text, bytesTruncated: false };
  }
  // Slice by byte length, then trim to the nearest valid UTF-8 boundary to
  // avoid a stray replacement character at the cut point.
  const sliced = buf.subarray(0, maxBytes).toString("utf8");
  const safe = sliced.endsWith("\uFFFD") ? sliced.slice(0, -1) : sliced;
  if (!mask) return { text: safe, bytesTruncated: true };
  // A cut inside a credential can defeat exact matching. Intersect the
  // masked prefix with the masked whole so redaction never pulls bytes
  // from outside the requested range into the result.
  const prefix = mask(safe);
  const whole = mask(text);
  let end = 0;
  while (end < prefix.length && prefix[end] === whole[end]) end++;
  return { text: prefix.slice(0, safeBoundary(whole, end)), bytesTruncated: true };
}

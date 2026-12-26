import { codePoints, safeBoundary } from "../tools/os/read-document/document-position.js";
import { TOOL_RESULT_RENDER_CAP_CHARS } from "../session/conversation-turn.js";

const units = new Map([
  ["pdf", "page"], ["epub", "chapter"], ["mbox", "message"], ["pptx", "slide"], ["odp", "slide"],
]);

// Only the local commit path calls this, after registry masking and before
// the transcript loses extraction metadata. Budget for both batch and render.
export function capDocumentSummary(
  text: string, details: Record<string, unknown>, args: Record<string, unknown>, share: number, clipped = false,
): string {
  const cap = Math.min(share, TOOL_RESULT_RENDER_CAP_CHARS);
  if (typeof details.offset === "number") {
    return documentPart(text, details, args, cap);
  }
  const unit = units.get(String(details.format));
  const pages = Array.isArray(details.pagesExtracted) ? details.pagesExtracted : [];
  const first = Number(args.pagesFrom ?? 1);
  const total = Number(details.pageCount ?? details.slideCount);
  const end = Math.min(total, Number(args.pagesTo ?? total));
  const next = first + pages.length;
  const contiguous = pages.every((page, i) => page === first + i);
  const more = unit && next <= end && pages.length > 0;
  const deferred = Array.isArray(details.warnings) && details.warnings.some(warning =>
    warning === "EPUB chapter budget exhausted at chapter " + next + "; remaining chapters were skipped (use pagesFrom=" + next + ")" ||
    warning === "MBOX text budget exhausted at message " + next + ". Use pagesFrom=" + next + " to resume.");
  const sourceCut = clipped || (details.truncated === true && !deferred);
  if (text.length <= cap && !sourceCut && !more) return text;

  const budget = cap - 200;
  function show(reason: string, stop = budget) {
    if (stop > 0 && /[\uD800-\uDBFF]/.test(text.charAt(stop - 1))) stop--;
    return text.slice(0, stop).trimEnd() + "\n… [truncated. " + reason + "]";
  }
  const range = (start: number, last: number) =>
    "Call os.fs.read_document with pagesFrom: " + start + ", pagesTo: " + last + ".";

  if (details.format === "eml") {
    // MIME body parts have no visible dividers. Only use the reader's
    // own continuation when all the preceding output actually fits.
    if (text.length <= budget && !clipped && Array.isArray(details.warnings)) {
      for (const warning of details.warnings) {
        const match = /^(?:MIME text budget exhausted at part \d+; further text was skipped\.|MIME attachments were deferred\.) Use pagesFrom=(\d+) /.exec(warning);
        if (match && Number(match[1]) > first) return show("Resume with pagesFrom: " + match[1] + ".");
      }
    }
    return show("MIME part may be incomplete. A range cannot resume inside a part. " + range(first, first));
  }
  if (!unit) return show("Only a prefix is shown. No page continuation for this format.");
  if (!contiguous) return show("Extraction missed a " + unit + ". Check the source before continuing.");
  if (text.length <= budget && more && !sourceCut) return show(range(next, end));

  // Never infer a page number from arbitrary document text. Check the
  // entire divider sequence against the extractor, including duplicates.
  // PPTX may place a divider directly after the preceding slide's text.
  if (args.pageSeparators !== false && pages.length && !sourceCut) {
    const marker = new RegExp("--- " + unit + " (\\d+) ---", "g");
    let index = 0;
    let boundary = 0;
    let resume = first;
    for (const match of text.matchAll(marker)) {
      if (Number(match[1]) !== pages[index++]) { index = -1; break; }
      if (match.index <= budget && index > 1) {
        boundary = match.index;
        resume = Number(match[1]);
      }
    }
    if (index === pages.length) {
      if (boundary && resume <= end) return show(range(resume, end), boundary);
      return show("The " + unit + " " + first + " is incomplete. A page range cannot resume inside it.");
    }
  }
  if (pages.length > 1 && end >= first)
    return show("Boundaries uncertain. Retry one " + unit + " at a time. " + range(first, first));
  return show("The " + unit + " " + first + " may be incomplete. Check the source before continuing.");
}

const TRAILER = " (truncated)".length;

export function shortDocument(text: string): string {
  return text.replace(/\r\n/g, "\n").trimEnd().split("\n").filter(line => line.trim()).join("\n");
}

export function documentPart(
  summary: string, details: Record<string, unknown>, args: Record<string, unknown>, cap: number, cloud = false,
): string {
  const offset = Number(details.offset ?? 0);
  const notice = String(details.notice ?? "");
  const text = summary.slice(notice.length);
  const first = Number(args.pagesFrom ?? 1);
  const pages = Array.isArray(details.pagesExtracted) ? details.pagesExtracted : [];
  const end = Math.min(Number(details.pageCount ?? details.slideCount), Number(args.pagesTo ?? Infinity));
  const next = first + pages.length;
  const morePages = units.has(String(details.format)) && pages.length && next <= end;
  const base = { ...args, format: details.format };
  const hint = (change: Record<string, unknown>) => "\n… [truncated] " + JSON.stringify({
    tool: "os.fs.read_document", args: { ...base, ...change },
  });
  const ask = "\n… [truncated] Ask the user for a shorter path or a smaller selection.";
  let suffix = "";
  if (morePages) {
    suffix = pages.every((page, i) => page === first + i)
      ? hint({ pagesFrom: next, pagesTo: end, offset: 0 })
      : "\n… [truncated] Extraction missed a page. Check the source with the user.";
  }
  if (details.truncated) {
    const resume = Array.isArray(details.warnings) && details.warnings.map(String)
      .map(w => /^(?:MIME .*|EPUB chapter budget .*|MBOX text budget .*)[Uu]se pagesFrom=(\d+)/.exec(w))
      .find(m => m && Number(m[1]) > first);
    suffix = resume ? hint({ pagesFrom: Number(resume[1]), offset: 0 })
      : "\n… [truncated] Extraction limit reached. Ask the user for a smaller selection.";
  }
  if (!suffix && !details.moreText && summary.length <= cap) {
    if (cloud || offset || notice) return summary;
    // A one-shot local read retains the compressor's historical presentation.
    return shortDocument(summary);
  }
  if (details.privateArgs) suffix = ask;
  const room = cap - notice.length - TRAILER;
  if (!details.moreText && text.length + suffix.length <= room) return summary + suffix;

  const reserve = hint({ offset: offset + text.length }).length;
  let stop = Math.min(text.length, room - reserve);
  if (details.privateArgs || stop < 1) return notice + ask;
  const floor = Math.floor(stop * 0.8);
  const line = text.lastIndexOf("\n", stop - 1);
  const space = text.lastIndexOf(" ", stop - 1);
  if (line >= floor) stop = line + 1;
  else if (space >= floor) stop = space + 1;
  stop = safeBoundary(text, stop);
  if (!stop) return notice + ask;
  const part = text.slice(0, stop);
  return notice + part + hint({ offset: offset + codePoints(part) });
}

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

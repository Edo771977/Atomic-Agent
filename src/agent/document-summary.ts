import { codePoints, OMITTED_TEXT_NOTICE, safeBoundary } from "../tools/os/read-document/document-position.js";

const pagedFormats = new Set(["pdf", "epub", "mbox", "pptx", "odp"]);

const TRAILER = " (truncated)".length;

export function shortDocument(text: string): string {
  return text.replace(/\r\n/g, "\n").trimEnd().split("\n").filter(line => line.trim()).join("\n");
}

export function documentPart(
  summary: string, details: Record<string, unknown>, args: Record<string, unknown>, cap: number, cloud = false,
): string {
  // A smaller cloud window can still page the extracted body. Never
  // count the final extraction warning as resumable source characters.
  if (cloud && details.textOmitted && summary.endsWith(OMITTED_TEXT_NOTICE)) {
    if (summary.length <= cap) return summary;
    summary = summary.slice(0, -OMITTED_TEXT_NOTICE.length);
  }
  const offset = Number(details.offset ?? 0);
  const notice = String(details.notice ?? "");
  const text = summary.slice(notice.length);
  const first = Number(args.pagesFrom ?? 1);
  const pages = Array.isArray(details.pagesExtracted) ? details.pagesExtracted : [];
  const end = Math.min(Number(details.pageCount ?? details.slideCount), Number(args.pagesTo ?? Infinity));
  const next = first + pages.length;
  const morePages = pagedFormats.has(String(details.format)) && pages.length && next <= end;
  const base = { ...args, format: details.format };
  const ask = "\n… [truncated] Ask the user for a shorter path or a smaller selection.";
  const hint = (change: Record<string, unknown>, reason = "") => details.privateArgs ? ask : "\n… [truncated] " + reason + JSON.stringify({
    tool: "os.fs.read_document", args: { ...base, ...change },
  });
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
    if (resume && (cloud || !details.retryMaxBytes || !/^MIME part /.test(resume[0]))) suffix = hint({ pagesFrom: Number(resume[1]), offset: 0 });
    else if (cloud && details.textOmitted) suffix = OMITTED_TEXT_NOTICE;
    else if (cloud) suffix = "\n… [truncated] Extraction limit reached. Ask the user for a smaller selection.";
    else if (details.retryMaxBytes) {
      suffix = hint({ maxBytes: details.retryMaxBytes, offset: 0 }, "Increase maxBytes and restart. ");
    } else suffix = OMITTED_TEXT_NOTICE;
  }
  if (!suffix && !details.moreText && summary.length <= cap) {
    if (cloud || offset || notice) return summary;
    // A one-shot local read retains the compressor's historical presentation.
    return shortDocument(summary);
  }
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

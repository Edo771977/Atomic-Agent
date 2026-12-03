import type { JudgeVerdict, ResearchResult, UnverifiedReason } from "./research-types.js";

const REASON_TEXT: Record<UnverifiedReason, string> = {
  quote_not_on_page: "the quote is not on the page",
  quote_too_short: "the quote is too short to check",
  number_not_in_quote: "a number in the claim is not in the quote",
};

const JUDGE_LABEL: Record<JudgeVerdict, string> = {
  conflict: "same measure, different figures",
  different_measures: "different measures",
  unclear: "unclear from the quotes",
};

function literal(text: string): string {
  return text.replace(/\s+/gu, " ").trim()
    .replace(/[&<>]/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!)
    .replace(/[\\`*_[\]]/gu, char => "\\" + char);
}

/** A quote as a Markdown blockquote: one line, no stray `>` breaking out. */
function blockquote(text: string): string {
  return `> ${literal(text)}`;
}

/** `[title](url)`, the URL alone when there is no title; brackets in titles escaped. */
function link(url: string, title: string | undefined): string {
  const label = literal((title ?? "").replace(/[[\]]/g, ""));
  const parsed = URL.parse(url);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) {
    return label || "source unavailable";
  }
  const href = parsed.href.replace(/[()]/gu, char => char === "(" ? "%28" : "%29");
  return label.length > 0 ? `[${label}](${href})` : `<${href}>`;
}

/**
 * The `research.deep` report as Markdown (ATO-2133): Summary, Findings
 * (each with its link and exact quote), Contradictions, Unverified
 * claims, then the sources that could not be read. Pure.
 */
export function renderResearchReport(result: ResearchResult, generatedAt: Date, options: { generatedSummary?: boolean } = {}): string {
  const lines: string[] = [`# Research: ${literal(result.question)}`, ""];
  lines.push(
    `_${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC. ${result.pagesRead} page(s) read, ` +
      `${result.verified.length} verified finding(s), ${result.unverified.length} unverified._`,
    "",
  );
  lines.push("## Summary", "");
  lines.push(result.summary.trim().length > 0 ? literal(result.summary) : "No verified findings to summarise.", "");
  lines.push(
    options.generatedSummary === false
      ? "_Checked quotations were located in the captured page text after normalization. The check does not establish that the source is correct or that its quote entails the claim._"
      : "_The summary is written by the model from the verified findings below. Each finding's quote was located on its page after normalization; the claim restating it was not judged._",
    "",
  );
  if (result.subQuestions.length > 0) {
    lines.push("Sub-questions:", "");
    result.subQuestions.forEach((q, i) => lines.push(`${i + 1}. ${literal(q)}`));
    lines.push("");
  }

  lines.push("## Findings", "");
  if (result.verified.length === 0) lines.push("None verified.", "");
  result.verified.forEach((f, i) => {
    lines.push(`${i + 1}. ${literal(f.claim)} (${link(f.url, f.title)})`, "");
    lines.push(`   ${blockquote(f.quote)}`, "");
    if (f.derived.length > 0) lines.push(`   Computed: ${literal(f.derived.join("; "))}`, "");
  });

  lines.push("## Contradictions", "");
  if (result.contradictions.length === 0) {
    lines.push("No conflicting numbers found between sources on the same sub-question.", "");
  }
  for (const c of result.contradictions) {
    const where = result.subQuestions[c.subQuestion] ?? `sub-question ${c.subQuestion + 1}`;
    lines.push(
      `- ${literal(where)}: ${literal(c.values[0])} (${link(c.a.url, c.a.title)}) vs ${literal(c.values[1])} (${link(c.b.url, c.b.title)}). ` +
        "The figures may measure different things; check both quotes.",
    );
    if (c.judgement) {
      const note = c.judgement.note ? ` (${literal(c.judgement.note)})` : "";
      lines.push(`  Model review: ${JUDGE_LABEL[c.judgement.verdict]}${note}. The flag and citations are retained.`);
    }
  }
  if (result.contradictions.length > 0) lines.push("");

  lines.push("## Unverified claims", "");
  if (result.unverified.length === 0) lines.push("None.", "");
  for (const u of result.unverified) {
    const numbers = u.unsupportedNumbers && u.unsupportedNumbers.length > 0 ? ` (${literal(u.unsupportedNumbers.join(", "))})` : "";
    lines.push(`- ${literal(u.claim)} (${link(u.url, u.title)}): ${REASON_TEXT[u.reason]}${numbers}.`);
    lines.push(`  ${blockquote(u.quote)}`);
  }
  if (result.unverified.length > 0) lines.push("");

  if (result.skipped.length > 0) {
    lines.push("## Sources not read", "");
    for (const s of result.skipped) lines.push(`- ${literal(s.target)}: ${literal(s.reason)}`);
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

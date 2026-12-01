import { Script } from "node:vm";
import { CANVAS_LIMITS } from "./canvas-limits.js";

/**
 * ATO-2457: check the script of a page `canvas.render` is about to save,
 * before anyone sees it. A page whose script does not parse draws as a
 * blank or half-built card, and the model never learns why; here the call
 * fails with the line and a fixed diagnostic, so the model fixes it on
 * the next step (Claude artifacts' "Try fixing", Cursor's lint-after-edit).
 *
 * Only parsing: `new vm.Script` compiles the text and runs nothing. Checked
 * are the inline classic scripts (no `type`, or a JavaScript one); a module
 * script (`import` is not classic syntax), JSON, templates and other types
 * are left alone. A `<script src>` cannot be checked here and is refused.
 * This is a bounded diagnostic, not HTML sanitization, network isolation
 * or a security sandbox. No browser, loader or script execution is used.
 */

export interface ScriptProblem {
  /** 1-based: which `<script>` of the page. */
  script: number;
  /** 1-based line in the page as the model wrote it; 0 when unknown. */
  line: number;
  message: string;
}

const JS_TYPES = /^(?:|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript|text\/jscript)$/i;
/** At most this many problems are reported; the model fixes them and calls again. */
export const SCRIPT_PROBLEMS_MAX = 3;

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : new RegExp(`(?:^|\\s)${name}(?:\\s|$)`, "i").test(attrs) ? "" : undefined;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** The line V8 names in a SyntaxError's stack (`script-2.js:5`), or 0. */
function errorLine(err: unknown, filename: string): number {
  const stack = err instanceof Error && typeof err.stack === "string" ? err.stack : "";
  const m = new RegExp(`${filename.replace(/[.]/g, "\\.")}:(\\d+)`).exec(stack);
  return m ? Number(m[1]) : 0;
}

/** The first problems with the page's scripts; empty when every one parses. */
export function checkPageScripts(html: string, signal?: AbortSignal): ScriptProblem[] {
  signal?.throwIfAborted();
  if (Buffer.byteLength(html, "utf8") > CANVAS_LIMITS.inputBytes) {
    return [{ script: 0, line: 0, message: "page exceeds the 1 MiB UTF-8 input budget" }];
  }
  const blocks: Array<{ script: number; attrs: string; body: string; tag: number; start: number }> = [];
  const opening = /<script\b/gi;
  const closing = /<\/script\s*>/gi;
  let classicBytes = 0;
  let match: RegExpExecArray | null;
  // Advance monotonically. An unterminated body is scanned once, rather than
  // retrying a lazy whole-body regexp at every subsequent opening tag.
  while ((match = opening.exec(html)) !== null) {
    signal?.throwIfAborted();
    const script = blocks.length + 1;
    const problem = (message: string): ScriptProblem[] => [{ script, line: lineAt(html, match!.index), message }];
    if (script > CANVAS_LIMITS.scriptTags) return problem("at most 64 script tags per canvas");
    let end = match.index + match[0].length;
    let quote = "";
    for (; end < html.length; end++) {
      const char = html[end]!;
      if (quote) { if (char === quote) quote = ""; }
      else if (char === "'" || char === '"') quote = char;
      else if (char === ">") break;
    }
    if (end === html.length) return problem("unterminated script opening tag");
    closing.lastIndex = end + 1;
    const finish = closing.exec(html);
    if (!finish) return problem("unterminated script body");
    const attrs = html.slice(match.index + match[0].length, end);
    const body = html.slice(end + 1, finish.index);
    if (attr(attrs, "src") === undefined && JS_TYPES.test((attr(attrs, "type") ?? "").trim())) {
      classicBytes += Buffer.byteLength(body, "utf8");
      if (classicBytes > CANVAS_LIMITS.classicScriptBytes) return problem("classic scripts exceed the 256 KiB UTF-8 aggregate budget");
    }
    blocks.push({ script, attrs, body, tag: match.index, start: end + 1 });
    opening.lastIndex = finish.index + finish[0].length;
  }
  const problems: ScriptProblem[] = [];
  for (const { script: n, attrs, body, tag, start } of blocks) {
    signal?.throwIfAborted();
    if (problems.length >= SCRIPT_PROBLEMS_MAX) break;
    const src = attr(attrs, "src");
    if (src !== undefined) {
      problems.push({
        script: n,
        line: lineAt(html, tag),
        message: "uses a script source that cannot be checked here; put classic code inline (or use chart)",
      });
      continue;
    }
    const type = (attr(attrs, "type") ?? "").trim();
    if (!JS_TYPES.test(type) || !body.trim()) continue;
    const filename = `script-${n}.js`;
    try {
      new Script(body, { filename });
    } catch (err) {
      const inScript = errorLine(err, filename);
      problems.push({
        script: n,
        line: inScript > 0 ? lineAt(html, start) + inScript - 1 : 0,
        // V8 messages can echo credentials or instructions from source. Keep
        // only numeric coordinates and a closed diagnostic, never source text.
        message: "classic JavaScript compilation failed",
      });
    }
  }
  return problems;
}

/** The tool's error text for the problems: one line each, then what to do. */
export function scriptProblemsText(problems: readonly ScriptProblem[]): string {
  const lines = problems.map((p) => `- ${p.script > 0 ? `script ${p.script}` : "page"}${p.line > 0 ? ` (page line ${p.line})` : ""}: ${p.message}`);
  return [
    `the page's script has ${problems.length === 1 ? "a problem" : "problems"}, so nothing was saved:`,
    ...lines,
    "Fix the script and call canvas.render again with the whole page.",
  ].join("\n");
}

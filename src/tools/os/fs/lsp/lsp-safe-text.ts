import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FIELD_LIMIT = 64, RESPONSE_LIMIT = 512, PATH_BYTES = 4096;
export interface LspTextBudget { candidatesRemaining: number; statsRemaining: number }
export const createLspTextBudget = (): LspTextBudget => ({ candidatesRemaining: RESPONSE_LIMIT, statsRemaining: RESPONSE_LIMIT });
const uriPrefix = String.raw`(?:file:[\\/]|(?!https?:)[a-z][a-z0-9+.-]*:\/\/)`;
const localPrefix = String.raw`(?:[a-z]:[\\/]|\/(?!\/)|\\\\|\.{1,2}[\\/]|~[\\/]|(?!https?:)[a-z][a-z0-9+.-]*:\/(?!\/))`;
const pattern = String.raw`(?<uri>(?<![\w.+-])${uriPrefix}[^\s<>"'\x60]+)|(?<prefix>^|[\s(]|(?=["'\x60]))(?:(?<quote>["'\x60])(?<quoted>(?:${uriPrefix}|${localPrefix})[^\r\n]*?)(?:\k<quote>|(?<unclosed>$))|(?<bare>${localPrefix}[^\r\n"'\x60<>]+))`;

/** Probe budgets cover text lookup; the host's scope/input checks remain mandatory. */
export async function maskLspText(value: string, source: string, admit: (uri: string) => Promise<{ path: string }>, budget = createLspTextBudget()): Promise<string> {
  const clipped = value.length > 32768;
  value = value.slice(0, 32768);
  if (budget.candidatesRemaining <= 0 || budget.statsRemaining <= 0) return "[truncated]";
  const paths = new RegExp(pattern, "gim");
  let firstCandidateStart: number | undefined;
  let out = "", offset = 0, candidates = 0, stats = 0, parenCursor = 0, openParens = 0;
  for (let match; (match = paths.exec(value)) !== null;) {
    const groups = match.groups!, quoted = groups.quote !== undefined;
    let candidate = groups.uri ?? groups.quoted ?? groups.bare!;
    const start = match.index + (groups.uri ? 0 : (groups.prefix?.length ?? 0) + (quoted ? 1 : 0));
    firstCandidateStart ??= start;
    if (groups.unclosed !== undefined) {
      out += value.slice(offset, start) + (clipped ? "[truncated]" : "[path]"); offset = start + candidate.length;
      paths.lastIndex = offset; continue;
    }
    while (parenCursor < start) {
      const ch = value[parenCursor++];
      if (ch === "(") openParens++; else if (ch === ")") openParens = Math.max(0, openParens - 1);
    }
    let closing = openParens;
    while (!quoted && closing-- > 0 && candidate.endsWith(")")) candidate = candidate.slice(0, -1);
    if (Buffer.byteLength(candidate, "utf8") > PATH_BYTES || clipped && start + candidate.length >= value.length)
      return out + value.slice(offset, start) + "[truncated]";
    const ends = [candidate.length, ...Array.from(candidate.matchAll(/[\s\])},;!?]|\.(?=\s|$)|:(?![\\/])/g), m => m.index!)].sort((a, b) => b - a);
    let consumed = 0, rendered = false;
    for (const end of ends) {
      if (end === 0) continue;
      if (candidates >= FIELD_LIMIT || budget.candidatesRemaining <= 0) return value.slice(0, firstCandidateStart) + "[truncated]";
      candidates++; budget.candidatesRemaining--;
      const token = candidate.slice(0, end);
      if (/^(?!https?:)[a-z][a-z0-9+.-]*:\/\//i.test(token) && !/^file:/i.test(token)) { consumed = end; break; }
      const scheme = /^[a-z][a-z0-9+.-]*:/i.test(token) && !/^[a-z]:[\\/]/i.test(token);
      let native: string;
      try {
        if (scheme && /^file:/i.test(token)) {
          const uri = new URL(token);
          // Never resolve or stat a remote UNC target just to mask prose.
          if (uri.host !== "" && uri.host !== "localhost") { consumed = quoted ? end : token.search(/\s/) < 0 ? end : token.search(/\s/); break; }
          native = fileURLToPath(uri);
        } else if (scheme) native = fileURLToPath(new URL("file:" + token.slice(token.indexOf(":") + 1)));
        else native = token.startsWith("~/") || token.startsWith("~\\") ? resolve(homedir(), token.slice(2)) : token;
        if (/^(?:\\\\|\/\/)/.test(native)) { consumed = end; break; }
        if (!isAbsolute(native)) native = resolve(dirname(source), native);
        if (stats >= FIELD_LIMIT || budget.statsRemaining <= 0) return value.slice(0, firstCandidateStart) + "[truncated]";
        stats++; budget.statsRemaining--;
        if (!statSync(native).isFile()) continue;
      } catch (error) {
        if (["ENOENT", "ENOTDIR", "EINVAL", "ENAMETOOLONG"].includes((error as NodeJS.ErrnoException).code ?? "") || error instanceof TypeError) continue;
        consumed = end; break; // Indeterminate metadata must not expose a target.
      }
      let replacement = "[path]";
      try { const checked = await admit(pathToFileURL(native).href); replacement = scheme ? pathToFileURL(checked.path).href : checked.path; }
      catch { /* An existing refused target is replaced, never the surrounding text. */ }
      out += value.slice(offset, start) + replacement; offset = start + end;
      consumed = end; rendered = true; break;
    }
    if (consumed !== 0 && !rendered) { out += value.slice(offset, start) + "[path]"; offset = start + consumed; }
    // Revisit unconsumed prose so a later independent path is also inspected.
    paths.lastIndex = start + (consumed || Math.max(1, candidate.search(/\s/) < 0 ? candidate.length : candidate.search(/\s/))) + (quoted && consumed === candidate.length ? 1 : 0);
  }
  return out + value.slice(offset) + (clipped ? "[truncated]" : "");
}

import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Prose is not a path. Inspect only anchored, file-like tokens and existing targets. */
export async function maskLspText(value: string, source: string, admit: (uri: string) => Promise<{ path: string }>): Promise<string> {
  // Quoting determines boundaries for names with spaces. For bare paths take
  // the longest existing prefix, leaving ordinary trailing prose intact.
  const paths = /(^|[\s(]|(?=["'`]))(?:(["'`])((?:file:[\\/]|[a-z]:[\\/]|\/(?!\/)|\\\\|\.{1,2}[\\/]|~[\\/]|(?!https?:)[a-z][a-z0-9+.-]*:\/(?!\/))[^\r\n]*?)\2|((?:file:[\\/]|[a-z]:[\\/]|\/(?!\/)|\\\\|\.{1,2}[\\/]|~[\\/]|(?!https?:)[a-z][a-z0-9+.-]*:\/(?!\/))[^\r\n"'`<>]+))/gim;
  let out = "", offset = 0;
  for (let match; (match = paths.exec(value)) !== null;) {
    const quoted = match[2] !== undefined, candidate = match[3] ?? match[4]!;
    const start = match.index + match[1]!.length + (quoted ? 1 : 0);
    const ends = quoted ? [candidate.length] : [candidate.length, ...Array.from(candidate.matchAll(/[\s\])},;!?]|\.(?=\s|$)|:(?=\d|\s|$)/g), m => m.index!)].sort((a, b) => b - a);
    let consumed = 0, rendered = false;
    for (const end of ends) {
      if (end === 0) continue;
      const token = candidate.slice(0, end);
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
        if (!statSync(native).isFile()) continue; // Metadata only; prose and directory tokens stay unchanged.
      } catch (error) {
        if (["ENOENT", "ENOTDIR", "EINVAL"].includes((error as NodeJS.ErrnoException).code ?? "") || error instanceof TypeError) continue;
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
    paths.lastIndex = start + (consumed || Math.max(1, candidate.search(/\s/) < 0 ? candidate.length : candidate.search(/\s/))) + (quoted ? 1 : 0);
  }
  return out + value.slice(offset);
}

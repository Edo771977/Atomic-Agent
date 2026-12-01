import { splitCommandSegments } from "./command-segments.js";
import { liftSubstitutions } from "./command-substitution.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine } from "./shell-line-lexer.js";

/** Static command boundaries: quoted heredocs are data; expandable substitutions execute. */
export function credentialShellSegments(line: string): { codeLine: string; segments: string[][] } {
  const masked = maskHeredocBodies(line);
  const segments = splitCommandSegments(masked.text);
  const lifted = liftSubstitutions(masked.text, true, false, true);
  const tokens = lexShellLine(masked.restore(lifted?.outer ?? masked.text), "posix", undefined, true, false, true);
  for (const token of tokens ?? []) {
    if (token.kind !== "word" || !token.expandHeredoc) continue;
    for (const body of liftSubstitutions(token.text, true, true)?.inner ?? []) segments.push(...splitCommandSegments(body));
  }
  return { codeLine: masked.text, segments };
}

/** A renamed -t selector must not turn a native fixture into a successful no-op. */
export function nativeFixturePassed(output: string): boolean {
  const lines = output.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/).filter(line => /^\s*Tests\s/.test(line));
  if (lines.length !== 1) return false;
  const match = /^\s*Tests\s+1 passed(?: \| (\d+) skipped)? \((\d+)\)\s*$/.exec(lines[0]!);
  return match !== null && Number(match[2]) === 1 + Number(match[1] ?? 0);
}

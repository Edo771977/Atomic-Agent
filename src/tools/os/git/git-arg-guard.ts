/**
 * Refuse a model-supplied git argument that git would read as an option
 * (ATO-2731).
 *
 * The `os.git.*` tools pass revisions, ranges, remote names and branch
 * names to git as separate argv entries. Git does not know they came
 * from a tool argument: a `revision` of `--output=/some/file` makes the
 * "read-only" `git show` / `git log` / `git diff` write a file, and a
 * `remote` of `--upload-pack=<program>` makes `git fetch` run a program.
 * The tool's read-only flag and its approval preview would both say
 * something harmless.
 *
 * So every such value is refused when it starts with `-`, with no
 * caller or role exemption. No real revision, range or ref starts
 * with `-`: `git check-ref-format` forbids it, and a range always starts
 * with a revision (or `^`). Leading whitespace is skipped before the
 * check so `" --output=x"` cannot slip past a later trim.
 *
 * The fork also checks paths (even after `--`), config values and
 * messages before any normalization or repository probe. Use `./-x`
 * to name a dash-prefixed file. NUL/CR/LF and leading Unicode dash
 * lookalikes are refused conservatively; errors never echo the value.
 *
 * Rejecting instead of inserting `--end-of-options` keeps the tools
 * working with any git version (that flag needs git 2.24+) and gives the
 * model a clear error instead of git's "bad revision". Precedent: Git's
 * own advice for scripts, and the `git-checkout.ts` / `git-commit.ts`
 * checks in this folder, which already refuse a leading `-`.
 */

/** Throws when `value` would be parsed by git as an option. */
export function refuseOptionLike(
  tool: string,
  field: string,
  value: string | undefined,
  options: { allowLineBreaks?: boolean } = {},
): void {
  if (value === undefined) return;
  if (/^[\s]*[-\u2212\u2013]/u.test(value)) {
    throw new Error(
      `${tool}: \`${field}\` must not start with '-' (git would read it as an option)`,
    );
  }
  if ((options.allowLineBreaks ? /\0/ : /[\0\r\n]/).test(value)) {
    throw new Error(`${tool}: \`${field}\` must not contain NUL, LF or CR`);
  }
}

/** Validate original input bytes before a parser can trim them away. */
export function refuseGitOperands(
  tool: string,
  args: Record<string, unknown>,
  fields: readonly string[],
): void {
  for (const field of fields) {
    const values = Array.isArray(args[field]) ? args[field] : [args[field]];
    for (const value of values) {
      if (typeof value === "string") refuseOptionLike(tool, field, value);
    }
  }
}

/** Git helper protocols can execute programs; file URLs hide local reads. */
export function refuseUnsafeGitTransport(tool: string, field: string, value: string | undefined): void {
  refuseOptionLike(tool, field, value);
  const source = value?.trimStart();
  const scheme = source?.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]?.toLowerCase();
  if (source !== undefined && (
    /^(?:ext|fd|file):/i.test(source) || /^[^:]+::/.test(source) ||
    scheme !== undefined && !(process.platform === "win32" && /^[A-Za-z]:[\\/]/.test(source)) && !["https", "http", "ssh", "git"].includes(scheme)
  )) {
    throw new Error(`${tool}: \`${field}\` uses a refused Git transport`);
  }
}

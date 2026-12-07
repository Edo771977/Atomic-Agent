/**
 * ATO-2758: literal launch previews for POSIX shells and PowerShell.
 * Windows defaults to PowerShell. Command Prompt syntax remains unavailable:
 * percent/delayed expansion needs a separate verified implementation.
 */

export type PrintEnvShell = "posix" | "powershell";

export const PRINT_ENV_SHELLS: readonly PrintEnvShell[] = ["posix", "powershell"];

/** PowerShell on Windows, a POSIX shell everywhere else. */
export function defaultPrintEnvShell(platform: NodeJS.Platform): PrintEnvShell {
  return platform === "win32" ? "powershell" : "posix";
}

export function parsePrintEnvShell(value: string): PrintEnvShell | null {
  const v = value.trim().toLowerCase();
  if (v === "posix" || v === "sh" || v === "bash" || v === "zsh") return "posix";
  if (v === "powershell" || v === "pwsh") return "powershell";
  return null;
}

/** sh/bash/zsh: bare when safe, else single quotes with `'\''` for a quote. */
export function posixQuote(value: string): string {
  return /^[\w@%+=:,./-]*$/.test(value) && value !== "" ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * PowerShell literal string: ASCII and typographic single quotes doubled.
 * Nothing expands in it. Bare only for plain words: `,` builds an array,
 * a leading `@` splats, and a bare `--` is eaten by the parser.
 */
export function powershellQuote(value: string): string {
  return /^[\w+=:./\\-]+$/.test(value) && value !== "--" ? value : `'${value.replace(/['\u2018-\u201b]/g, quote => quote + quote)}'`;
}

export function formatEnvLine(shell: PrintEnvShell, name: string, value: string): string {
  if (shell === "powershell") return `$env:${name} = '${value.replace(/['\u2018-\u201b]/g, quote => quote + quote)}'`;
  return `export ${name}=${posixQuote(value)}`;
}

/** The command line; PowerShell needs `&` to run a quoted program path. */
export function formatCommandLine(shell: PrintEnvShell, binary: string, args: readonly string[]): string {
  if (shell === "powershell") {
    const program = powershellQuote(binary);
    const head = program.startsWith("'") || binary.startsWith("-") ? `& ${program}` : program;
    return [head, ...args.map(powershellQuote)].join(" ");
  }
  return [binary, ...args].map(posixQuote).join(" ");
}

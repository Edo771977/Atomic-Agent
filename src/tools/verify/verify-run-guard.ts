/**
 * The shell guard for `verify.run` (ATO-1266).
 *
 * `verify.run` executes a model-chosen command (kind `command`, the
 * `start` of a service or a page) in a copy of the working directory.
 * The copy is not a sandbox: `rm -rf ~` there reaches the real home
 * directory. So every command it would start goes through the same
 * pre-exec guard as `os.shell.run`: a hardline or policy rule refuses it
 * before anything runs, a `dangerous.*` rule makes it ask as
 * `shell_dangerous` every time, whatever a fan-out scope or a `shell`
 * grant covers.
 */
import {
  checkBrowserBypassArgv,
  checkBrowserBypassLine,
  checkShellCommandGuard,
  type GuardVerdict,
  type ShellGuardPolicy,
} from "../os/shell-command-guard/index.js";
import { stdinScriptOf } from "../os/shell/shell-command-argv.js";
import { needsShellInterpretation } from "../os/shell/shell-interpretation.js";
import { isDangerousGuardRule } from "../os/shell/shell.js";
import type { VerifyRunArgs } from "./verify-run-args.js";

/** One command `verify.run` would start, with the guard's answer. */
export interface VerifyGuardedCommand {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly verdict: GuardVerdict;
}

/** The guard's answer for a whole `verify.run` call. */
export interface VerifyGuardResult {
  /** The first refused command, if any: nothing runs. */
  readonly blocked: VerifyGuardedCommand | null;
  /** Commands the dangerous layer matched: the call asks as `shell_dangerous`. */
  readonly dangerous: readonly VerifyGuardedCommand[];
}

/**
 * What a command run's `stdin` executes (`stdinScriptOf`): the script
 * line a shell reads from it, and whether an interpreter runs code from
 * it no rule can read. `null` for plain input data, or no stdin.
 */
export function verifyRunStdinScript(args: VerifyRunArgs, cwd = args.cwd ?? process.cwd()): { lines: string[]; unreadable: boolean } | null {
  if (args.kind !== "command" || args.cmd === undefined) return null;
  const cmdArgs = args.args ?? [];
  return stdinScriptOf(args.cmd, cmdArgs, needsShellInterpretation(args.cmd, cmdArgs), args.stdin, cwd);
}

/**
 * Every command the call would start: none for a plain page. A script
 * a shell reads from `stdin` is listed too, as the command line it is.
 */
export function verifyRunCommands(
  args: VerifyRunArgs,
  cwd = args.cwd ?? process.cwd(),
): { cmd: string; args: readonly string[]; dialect?: "posix" }[] {
  if (args.kind === "command") {
    if (args.cmd === undefined) return [];
    const lines = verifyRunStdinScript(args, cwd)?.lines ?? [];
    return [{ cmd: args.cmd, args: args.args ?? [] }, ...lines.map((line) => ({ cmd: line, args: [], dialect: "posix" as const }))];
  }
  if (args.start === undefined || args.start.cmd.length === 0) return [];
  return [{ cmd: args.start.cmd, args: args.start.args ?? [] }];
}

/**
 * The guard verdict for one command, read the way `os.shell.run` reads
 * it: a browser-driving bypass first, then the rule layers; a command
 * line that needs a subshell is judged on its whitespace tokens so the
 * hardline and dangerous rules see the real binaries.
 */
export function guardVerifyCommand(
  cmd: string,
  args: readonly string[],
  cwd: string,
  policy?: ShellGuardPolicy,
  useShell = needsShellInterpretation(cmd, args),
): GuardVerdict {
  // No glob expansion: `verify.run` spawns argv as given.
  const execArgs = [...args];
  const commandLine = [cmd, ...execArgs].join(" ");
  const tokens = useShell ? commandLine.split(/\s+/).filter((t) => t.length > 0) : null;
  const input =
    tokens !== null && tokens.length > 0
      ? {
          cmd: tokens[0]!,
          rawArgs: tokens.slice(1),
          cwd,
          shellLine: commandLine,
          // `sh -c` on POSIX (`buildSubshellInvocation`); cmd.exe has no single quotes.
          ...(process.platform === "win32" ? {} : { shellQuoting: "posix" as const }),
        }
      : { cmd, rawArgs: execArgs, cwd };
  return (
    (useShell
      ? checkBrowserBypassLine(commandLine, cwd)
      : checkBrowserBypassArgv(cmd, execArgs, cwd)) ??
    checkShellCommandGuard(input, policy)
  );
}

export function guardVerifyRun(
  args: VerifyRunArgs,
  cwd: string,
  policy?: ShellGuardPolicy,
): VerifyGuardResult {
  const dangerous: VerifyGuardedCommand[] = [];
  for (const command of verifyRunCommands(args, cwd)) {
    const direct = guardVerifyCommand(command.cmd, command.args, cwd, policy);
    // Explicit environment assignments are part of this invocation too (for
    // example GIT_CONFIG_* can turn an innocent git verb into arbitrary code).
    const assignments = Object.entries(args.env ?? {}).map(([name, value]) => `${name}=${value}`);
    const environment = assignments.length === 0 ? direct : guardVerifyCommand("env", [...assignments, command.cmd, ...command.args], cwd, policy);
    // The environment probe above wraps argv. A shell command is one string,
    // so retain its code boundary when judging a requested marker removal.
    const markerRemoved = Object.entries(args.env ?? {}).some(([name, value]) => name.toUpperCase() === "ATOMIC_AGENT_TOOL_CHILD" && value === "");
    const markerReset = markerRemoved ? guardVerifyCommand(`env -u ATOMIC_AGENT_TOOL_CHILD ${command.cmd}`, command.args, cwd, policy, true) : null;
    const selected = direct.action === "block" ? direct : environment.action === "block" ? environment :
      markerReset?.action === "block" ? markerReset : markerReset?.requireExplicitDecision ? markerReset :
      direct.requireExplicitDecision ? direct :
      environment.action === "approval_required" && isDangerousGuardRule(environment.rule) ? environment : direct;
    const explicit = direct.requireExplicitDecision || environment.requireExplicitDecision || markerReset?.requireExplicitDecision;
    const verdict: GuardVerdict = selected.action !== "block" && explicit
      ? { ...selected, action: "approval_required", requireExplicitDecision: true } : selected;
    const guarded = { ...command, verdict };
    if (verdict.action === "block") return { blocked: guarded, dangerous };
    if (verdict.action === "approval_required" && (isDangerousGuardRule(verdict.rule) || verdict.requireExplicitDecision)) {
      dangerous.push(guarded);
    }
  }
  return { blocked: null, dangerous };
}

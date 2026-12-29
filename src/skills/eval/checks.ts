import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { powershellPath, WINDOWS_JOB_API } from "../../sandbox/tool-windows-job.js";
import { windowsCommandInterpreter } from "../../sandbox/windows-system-executable.js";
import { buildCommandEnv } from "../../sandbox/command-env.js";
import type { SkillEvalJudge } from "./judge.js";
import type { SkillEvalCheck, SkillEvalCheckType } from "./task-set.js";

/** One check's verdict, as stored in a run result. */
export interface SkillEvalCheckOutcome {
  type: SkillEvalCheckType;
  passed: boolean;
  /** Short reason, for a person reading why a run failed. */
  detail: string;
  /** `judge` only: the judge's 1..5 score; absent when the judge gave none. */
  score?: number;
}

export interface RunChecksInput {
  /** The agent's final reply; empty when it gave none. */
  answer: string;
  /** The run's working folder; `command` checks run here. */
  workingDir: string;
  /** Folder of the tasks file; `command` checks get it as `SKILL_EVAL_TASKS_DIR` to reach their helper scripts. */
  tasksDir?: string;
  /** The task's prompt, shown to the judge. */
  prompt?: string;
  /** Grades `judge` checks; without one a `judge` check fails as unavailable. */
  judge?: SkillEvalJudge | null;
}

/**
 * Run every check against one run. All checks are run (not stopped at the
 * first failure) so a result shows each one's verdict.
 */
export async function runChecks(
  checks: readonly SkillEvalCheck[],
  input: RunChecksInput,
): Promise<SkillEvalCheckOutcome[]> {
  const outcomes: SkillEvalCheckOutcome[] = [];
  for (const check of checks) outcomes.push(await runCheck(check, input));
  return outcomes;
}

export async function runCheck(
  check: SkillEvalCheck,
  input: RunChecksInput,
): Promise<SkillEvalCheckOutcome> {
  switch (check.type) {
    case "exact": {
      const got = normalizeAnswer(input.answer, check.caseSensitive);
      const want = normalizeAnswer(check.expected, check.caseSensitive);
      return {
        type: "exact",
        passed: got === want,
        detail: got === want ? "matched" : `expected ${JSON.stringify(want)}, got ${JSON.stringify(clip(got))}`,
      };
    }
    case "regex": {
      const passed = new RegExp(check.pattern, check.flags).test(input.answer);
      return { type: "regex", passed, detail: passed ? "matched" : `no match for /${check.pattern}/${check.flags}` };
    }
    case "command":
      return runCommandCheck(check.run, check.timeoutMs, input);
    case "judge": {
      if (!input.judge) return { type: "judge", passed: false, detail: "no judge configured" };
      try {
        const verdict = await input.judge.score({
          prompt: input.prompt ?? "",
          reply: input.answer,
          rubric: check.rubric,
          reference: check.reference,
        });
        const passed = !verdict.parseFallback && verdict.score >= check.minScore;
        const reason = verdict.reason ? `: ${clip(verdict.reason, 200)}` : "";
        return { type: "judge", passed, score: verdict.score, detail: `score ${verdict.score}/5 (pass at ${check.minScore})${reason}` };
      } catch (err) {
        return { type: "judge", passed: false, detail: `judge failed: ${err instanceof Error ? err.message : String(err)}` };
      }
    }
  }
}

/**
 * What an `exact` check compares: trimmed, one wrapping pair of quotes,
 * backticks or `**` removed, one trailing period removed, runs of
 * whitespace collapsed, lower-cased unless `caseSensitive`. Models wrap a
 * bare answer in markdown or end it with a period; neither should fail it.
 */
export function normalizeAnswer(text: string, caseSensitive = false): string {
  let s = text.trim();
  // A period after the markup (`**3**.`) comes off first, so the wrapper
  // below is seen; one inside it (`**3.**`) comes off after.
  const outerPeriod = s.endsWith(".");
  if (outerPeriod) s = s.slice(0, -1).trimEnd();
  for (const [open, close] of [["**", "**"], ["`", "`"], ['"', '"'], ["'", "'"]] as const) {
    if (s.length >= open.length + close.length && s.startsWith(open) && s.endsWith(close)) {
      s = s.slice(open.length, s.length - close.length).trim();
    }
  }
  if (!outerPeriod && s.endsWith(".")) s = s.slice(0, -1).trimEnd();
  s = s.replace(/\s+/g, " ");
  return caseSensitive ? s : s.toLowerCase();
}

/**
 * Run `command` through the platform shell in the run's folder. The reply
 * goes in on stdin and in a temp file named by `SKILL_EVAL_ANSWER_FILE`.
 * The environment is filtered like `os.shell.run` (`buildCommandEnv`), so
 * provider keys do not reach a check.
 */
async function runCommandCheck(
  command: string,
  timeoutMs: number,
  input: RunChecksInput,
): Promise<SkillEvalCheckOutcome> {
  const answerDir = await mkdtemp(join(tmpdir(), "atomic-skill-eval-answer-"));
  const answerFile = join(answerDir, "answer.txt");
  let outcome: SkillEvalCheckOutcome | undefined;
  try {
    outcome = await evaluate();
    return outcome;
  } finally {
    try {
      await rm(answerDir, { recursive: true, force: true });
    } catch {
      // Preserve the verdict and continue the other checks. File errors can
      // contain the answer path, so never copy their message into the result.
      if (outcome) outcome.detail += ". Temporary answer cleanup failed.";
    }
  }

  async function evaluate(): Promise<SkillEvalCheckOutcome> {
    await writeFile(answerFile, input.answer, "utf8");
    const result = await spawnShell(command, {
      cwd: input.workingDir,
      env: {
        ...buildCommandEnv(process.env),
        SKILL_EVAL_ANSWER_FILE: answerFile,
        ...(input.tasksDir ? { SKILL_EVAL_TASKS_DIR: input.tasksDir } : {}),
      },
      stdin: input.answer,
      timeoutMs,
    });
    if (result.unconfirmed) return { type: "command", passed: false, detail: "timed out; the command may still be running" };
    if (result.timedOut) return { type: "command", passed: false, detail: `timed out after ${timeoutMs}ms` };
    if (result.error) return { type: "command", passed: false, detail: `could not run: ${result.error}` };
    const passed = result.exitCode === 0;
    const tail = clip(result.output.trim(), 300);
    return {
      type: "command",
      passed,
      detail: passed ? "exit 0" : `exit ${result.exitCode ?? "signal"}${tail ? `: ${tail}` : ""}`,
    };
  }
}

const CLOSE_LIMIT_MS = 2_000;

interface ShellResult {
  unconfirmed?: boolean;
  exitCode: number | null;
  output: string;
  timedOut: boolean;
  error: string | null;
}

// Start cmd inside the existing kill-on-close job. Only the PowerShell
// supervisor holds its handle. Killing that child closes the job even
// when cmd has already exited and a grandchild has inherited the pipes.
// The command is data, never interpolated into the PowerShell program.
const supervisor = `
$ErrorActionPreference='Stop'
${WINDOWS_JOB_API}
$job=New-AtomicToolJob ('Local\\atag-'+[Guid]::NewGuid().ToString('N'))
try {
  $line=$env:ATOMIC_CHECK_LINE
  $shell=$env:ATOMIC_CHECK_SHELL
  $env:ATOMIC_CHECK_LINE=$null
  $env:ATOMIC_CHECK_SHELL=$null
  [Console]::OpenStandardError().WriteByte(0)
  $code=Start-AtomicToolJob $job $shell $line
  exit $code
} finally {
  [void][AtomicToolJob]::CloseHandle($job)
}`;

function spawnShell(
  command: string,
  opts: { cwd: string; env: NodeJS.ProcessEnv; stdin: string; timeoutMs: number },
): Promise<ShellResult> {
  return new Promise((resolveResult) => {
    let output = "";
    let timedOut = false;
    let exited = false;
    let unconfirmed = false;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const done = (result: ShellResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult(result);
    };
    // Its own process group, so a timeout stops the command and not only the
    // shell around it (on Linux `sh -c` leaves the command running otherwise).
    const group = process.platform !== "win32";
    const child = group
      ? spawn(command, { cwd: opts.cwd, env: opts.env, shell: true, detached: true, stdio: "pipe" })
      : spawn(powershellPath(), ["-NoProfile", "-NonInteractive", "-Command", supervisor], {
          cwd: opts.cwd, windowsHide: true, stdio: "pipe",
          env: { ...opts.env, ATOMIC_CHECK_SHELL: windowsCommandInterpreter(opts.env),
            ATOMIC_CHECK_LINE: `/d /s /c "${command}"` },
        });
    const keep = (chunk: Buffer): void => {
      // The last few KB are what explains a failure; never hold more.
      output = (output + chunk.toString("utf8")).slice(-4096);
    };
    child.stdout.on("data", keep);
    let ready = group;
    child.stderr.on("data", (chunk: Buffer) => {
      // Bound the Windows supervisor startup separately. The command gets
      // its original deadline, starting just before CreateProcessW.
      if (!ready && !timedOut && chunk[0] === 0) {
        ready = true;
        clearTimeout(timer);
        timer = setTimeout(stop, opts.timeoutMs);
        chunk = chunk.subarray(1);
      }
      if (ready) keep(chunk);
    });
    child.on("error", err => {
      if (!timedOut) done({ exitCode: null, output, timedOut: false, error: err.message });
      else unconfirmed = true;
    });
    child.on("exit", () => { exited = true; });
    child.on("close", code => {
      done({ exitCode: code, output, timedOut, unconfirmed,
        error: ready ? null : "Windows check supervisor unavailable" });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(opts.stdin);
    timer = setTimeout(stop, group ? opts.timeoutMs : 5_000);

    function stop() {
      timedOut = true;
      timer = setTimeout(() => {
        child.unref();
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
        done({ exitCode: null, output, timedOut: true, unconfirmed: true, error: null });
      }, CLOSE_LIMIT_MS);
      try {
        if (group && child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
        else unconfirmed = exited || !child.kill("SIGKILL");
      } catch {
        unconfirmed = true;
        if (group) {
          try { child.kill("SIGKILL"); } catch { /* Wait for close or the bound. */ }
        }
      }
    }
  });
}

function clip(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

/**
 * `runVerify` — the programmatic face of `verify.run`, shared by the
 * tool and by the fan-out contract (`runChecks`).
 *
 * One result shape for the three kinds: `ok`, `kind`, `isolated`,
 * `durationMs`, the kind's own fields, the `checks` outcomes and a
 * `summary` with failures first. `ok` means the run itself went well
 * AND every check passed; a check that fails to parse fails the run.
 */
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { guardVerifyRun } from "./verify-run-guard.js";
import { runInToolExecution, VERIFY_TOOL_EXECUTION, type ToolExecutionContext } from "../../approval/tool-execution-context.js";
import { activePolicy } from "../../policy/policy-active.js";
import { policyCallRefusal } from "../../policy/policy-enforce.js";
import { checkResearchLinks, probeResearchLink, type ResearchApproval, type ResearchProbe } from "./research-links.js";
import { APPROVE_RESEARCH_LINKS, maskVerificationSecrets, redactResearchUrl, researchUrlMayBeDisclosed, resolveVerifyCwd, uiVerificationUnavailable } from "./verify-authorization.js";
import { knownSecretsFromEnv, type KnownSecret } from "../../error-reporting/secret-detector.js";
import type { ShellGuardPolicy } from "../os/shell-command-guard/index.js";

import { readOsSandboxSettings } from "../../sandbox/os-sandbox.js";
import { getConfig, getStateSecretPaths, resolveStateDir, type AtomicAgentConfig } from "../../config/index.js";
import type { ProbeSample } from "./page-probe-script.js";
import type { VerifyGameSummary } from "./page-game-harness.js";
import type { VerifyScreenshot, VerifyShotTarget } from "./page-screenshots.js";
import { runCommandKind } from "./run-command-kind.js";
import { type BrowserLauncher, defaultBrowserLauncher, type PageRunOutcome, runPageKind } from "./run-page-kind.js";
import { type FetchLike, type RequestOutcome, runServiceKind } from "./run-service-kind.js";
import { type CheckOutcome, type CheckSubject, evaluateChecks } from "./verify-checks.js";
import { isArtifactKind, parseVerifyRunArgs, uiServiceUrl, type VerifyRunArgs, type VerifyRunKind } from "./verify-run-args.js";
import { runArtifactCheck, type ArtifactOutcome } from "./artifact-process.js";
import { OUTPUT_TAIL_CHARS } from "./spawn-verify-process.js";
import { APPROVED_IMPECCABLE, isImpeccableMarkup, runImpeccableCheck, type ApprovedImpeccable } from "./impeccable-check.js";
import { renderVerifyRunSummary } from "./verify-run-summary.js";
import { terminalAppHint } from "./terminal-app-hint.js";
import { createVerifyWorkspace, type VerifyWorkspace } from "./verify-workspace-copy.js";
import type { ResearchLinkVerdict } from "./research-check.js";
import type { VerificationInputIntegrity } from "./verify-input-integrity.js";
import { rebaseVerifyWorkspaceValue } from "./rebase-verify-workspace.js";

export interface VerifyRunResult {
  readonly ok: boolean;
  readonly kind: VerifyRunKind;
  readonly isolated: boolean;
  readonly warningCount?: number;
  readonly artifactStatus?: ArtifactOutcome["status"];
  readonly researchLinks?: readonly ResearchLinkVerdict[];
  readonly impeccableVersion?: string;
  readonly impeccableFindings?: readonly string[];
  readonly impeccableSuppressions?: readonly string[];
  readonly impeccableExceptions?: readonly string[];
  readonly impeccableExceptionCount?: number;
  readonly durationMs: number;
  /** A run that could not happen (no browser, bad cwd, spawn failure). */
  readonly error?: string;
  /** Setup/cancellation failures are distinct from a check that actually ran. */
  readonly errorCode?: "workspace-unavailable" | "cancelled";
  /**
   * The throwaway copy could not be removed afterwards (a file still
   * busy on Windows, say). A warning only: the run's own outcome — pass
   * or fail — stands.
   */
  readonly cleanupWarning?: string;
  /**
   * The call was cancelled while the executor ran. Its fields (command
   * line, exit code, output) are kept as evidence; the run never passes.
   */
  readonly aborted?: boolean;
  readonly commandLine?: string;
  readonly exitCode?: number | null;
  readonly timedOut?: boolean;
  readonly stdoutTail?: string;
  readonly stderrTail?: string;
  readonly ready?: boolean;
  readonly readyMs?: number | null;
  readonly requests?: readonly RequestOutcome[];
  readonly errors?: readonly string[];
  readonly consoleErrors?: readonly string[];
  readonly consoleWarnings?: readonly string[];
  readonly requestFailures?: readonly string[];
  readonly missingSelectors?: readonly string[];
  readonly probes?: Readonly<Record<string, ProbeSample[]>>;
  /** A page run's games (`game`), per game and summarised (`page-game-harness.ts`). */
  readonly games?: VerifyGameSummary;
  /** A page run's screenshots (`screenshot`), at most four (`page-screenshots.ts`). */
  readonly screenshots?: readonly VerifyScreenshot[];
  /** Screenshots that could not be taken or saved; not a failure of the run. */
  readonly screenshotErrors?: readonly string[];
  readonly checks?: readonly CheckOutcome[];
  /** What the failure means and what to do instead (a terminal-only program, say). */
  readonly hint?: string;
  readonly summary: string;
}

/**
 * What `verify.run` reads from the config: browser settings for page
 * runs and the workspace copy limit (`tools.verify.maxCopyBytes`, the
 * built-in 2 GiB when absent). A full `AtomicAgentConfig` fits.
 */
export type VerifyRunConfig = Pick<AtomicAgentConfig, "browser"> & {
  readonly paths?: Pick<AtomicAgentConfig["paths"], "stateDir">;
  readonly tools?: { readonly verify?: { readonly maxCopyBytes?: number } };
};

export interface VerifyRunContext {
  readonly inputIntegrity?: VerificationInputIntegrity;
  readonly shellPolicy?: ShellGuardPolicy;
  readonly workingDir: string;
  readonly changedPaths?: readonly string[];
  readonly knownSecrets?: readonly KnownSecret[];
  /** Test seam. The transport is still subject to an authorized research spec. */
  readonly researchProbe?: ResearchProbe;
  /** Browser settings and copy limit; `getConfig().browser` for page runs when omitted. */
  readonly config?: VerifyRunConfig;
  readonly signal?: AbortSignal;
  /**
   * Where a page run's `screenshot` goes (a fusion run's shots folder);
   * the temp screenshot folder when absent.
   */
  readonly screenshots?: VerifyShotTarget;
  /** `runChecks` only: the target for spec `index`, over `screenshots`. */
  readonly screenshotTargetFor?: (index: number) => VerifyShotTarget | undefined;
  /** Test seams. */
  readonly launchBrowser?: BrowserLauncher;
  readonly fetchImpl?: FetchLike;
  readonly workspace?: (workingDir: string) => Promise<VerifyWorkspace>;
}

function finish(
  base: Omit<VerifyRunResult, "ok" | "summary" | "checks" | "durationMs">,
  subject: CheckSubject,
  specs: readonly string[] | undefined,
  runOk: boolean,
  started: number,
): VerifyRunResult {
  // A run that did not happen (no browser, a server that never came up,
  // a command that could not start) evaluates nothing: `no errors` over
  // an empty error list would be the fake pass this tool exists to
  // refuse.
  const checks =
    specs === undefined || specs.length === 0
      ? undefined
      : base.error !== undefined
        ? specs.map((check) => ({ check, ok: false, detail: `not evaluated: ${base.error}` }))
        : evaluateChecks(specs, subject);
  const ok = runOk && (checks?.every((c) => c.ok) ?? true);
  const withoutSummary = { ...base, ok, durationMs: Date.now() - started, ...(checks === undefined ? {} : { checks }) };
  return { ...withoutSummary, summary: renderVerifyRunSummary({ ...withoutSummary, summary: "" }) };
}

// Budget the serialized arrays, including escaping and UTF-8 byte width.
function boundedDetectorDetails(lines: readonly string[], budget: number): string[] {
  const shown: string[] = [];
  let used = 2;
  for (const [index, line] of lines.entries()) {
    const after = lines.length - index - 1;
    const next = Buffer.byteLength(JSON.stringify(line)) + Number(index > 0);
    const reserve = after === 0 ? 0 : Buffer.byteLength(JSON.stringify(`+${after} more`)) + 1;
    if (used + next + reserve > budget) {
      shown.push(`+${after + 1} more`);
      break;
    }
    shown.push(line);
    used += next;
  }
  return shown;
}

interface ServiceVerification {
  whileReady?: (url: string) => Promise<void>;
  url?: string;
}

async function runInWorkspace(args: VerifyRunArgs, dir: string, isolated: boolean, ctx: VerifyRunContext, started: number, detector?: ApprovedImpeccable, approveResearch?: ResearchApproval, service?: ServiceVerification): Promise<VerifyRunResult> {
  const cwd = resolveVerifyCwd(dir, args.cwd, true);
  // The actual rebased argv, environment and cwd are guarded again immediately
  // before every executor. A copy is not a process sandbox.
  const guard = guardVerifyRun(args, cwd, ctx.shellPolicy);
  if (guard.blocked !== null) throw new Error(`verify.run: blocked by shell guard: ${guard.blocked.verdict.rule} - ${guard.blocked.verdict.reason}`);
  const policyRefusal = policyCallRefusal(activePolicy(), "verify.run", args, cwd);
  if (policyRefusal !== null) throw new Error(policyRefusal);
  ctx.signal?.throwIfAborted();
  const common = { kind: args.kind, isolated };
  if (process.platform === "linux" && readOsSandboxSettings().mode === "workspace" &&
      args.kind === "page" && args.start !== undefined) {
    throw new Error("Safe Mode: verify.run cannot launch a host browser against a page server in the private Linux network namespace.");
  }
  const ui = args.kind === "ui" ? await runImpeccableCheck(args, dir, cwd, detector, ctx.shellPolicy, ctx.signal) : undefined;
  if (ui !== undefined || isArtifactKind(args.kind)) {
    let out = isArtifactKind(args.kind) ? await runArtifactCheck(args.kind, args, dir, cwd, ctx.signal, args.kind === "files" ? ctx.changedPaths : undefined) : ui!;
    const delivery = args.kind === "research" || args.kind === "files";
    const known = delivery ? [...knownSecretsFromEnv(), ...(ctx.knownSecrets ?? [])] : [];
    if (args.kind === "research" && out.links?.length) {
      const eligible = out.links.filter(link => !link.ambiguous);
      const refusal = out.status === "fail" ? "local research check failed"
        : approveResearch === undefined || out.linkLimit || !eligible.length ? "network disabled or approval unavailable"
        : await approveResearch(eligible);
      const probe: ResearchProbe = ctx.researchProbe ?? ((url, signal) => probeResearchLink(url, signal, {
        allowUrl: target => researchUrlMayBeDisclosed(target, known),
      }));
      out = await checkResearchLinks(out, refusal === undefined ? probe : undefined, args.timeoutMs, ctx.signal, refusal);
    }
    const ok = out.status === "pass";
    let detail = out.status + ": " + out.detail;
    const researchLinks = out.researchLinks?.map(link => {
      const url = redactResearchUrl(link.url, known);
      if (url !== link.url) detail = detail.replaceAll(link.url, () => url);
      return { ...link, url, reason: maskVerificationSecrets(link.reason, known) };
    });
    const text = delivery ? maskVerificationSecrets(detail, known) : detail;
    const exitCode = out.status === "uncheckable" ? null : ok ? 0 : 1;
    const warningCount = ui === undefined
      ? (out.warningCount ?? 0)
      : (ui.findings?.filter(line => line.startsWith("warning: ")).length ?? 0);
    const evidenceCount = [ui?.findings, ui?.suppressions, ui?.usedExceptions].filter(lines => lines?.length).length;
    const evidenceBudget = Math.floor(8188 / Math.max(1, evidenceCount));
    return finish({ ...common, artifactStatus: out.status, ...(warningCount > 0 ? { warningCount } : {}), ...(researchLinks === undefined ? {} : { researchLinks }), stdoutTail: ui === undefined && !delivery ? text : text.slice(0, OUTPUT_TAIL_CHARS), exitCode,
      ...(ui === undefined ? {} : { impeccableVersion: ui.version, impeccableFindings: ui.findings === undefined ? undefined : boundedDetectorDetails(ui.findings, evidenceBudget), impeccableSuppressions: ui.suppressions === undefined ? undefined : boundedDetectorDetails(ui.suppressions, evidenceBudget), ...(ui.usedExceptions === undefined ? {} : { impeccableExceptions: boundedDetectorDetails(ui.usedExceptions, evidenceBudget), impeccableExceptionCount: ui.usedExceptions.length }) }),
      ...(out.status === "uncheckable" ? { error: ui !== undefined ? text.split("\n", 1)[0] : delivery ? text.slice(0, OUTPUT_TAIL_CHARS) : text } : {}), ...(out.timedOut ? { timedOut: true } : {}) },
      { kind: args.kind, stdout: text, stderr: "", exitCode }, args.checks, ok, started);
  }
  if (args.kind === "command") {
    const out = await runCommandKind(args, { cwd, workspaceRoot: dir, signal: ctx.signal });
    const runOk = out.spawnError === undefined && !out.timedOut && out.exitCode === 0;
    const hint = runOk ? undefined : terminalAppHint(out.stdout, out.stderr);
    return finish(
      { ...common, ...(hint === undefined ? {} : { hint }), commandLine: out.commandLine, exitCode: out.exitCode, timedOut: out.timedOut, stdoutTail: out.stdoutTail, stderrTail: out.stderrTail, ...(out.spawnError === undefined ? {} : { error: `could not start \`${out.commandLine}\`: ${out.spawnError}` }) },
      { kind: "command", exitCode: out.exitCode, timedOut: out.timedOut, stdout: out.stdout, stderr: out.stderr },
      args.checks, runOk, started,
    );
  }
  if (args.kind === "service") {
    const out = await runServiceKind(args, {
      cwd, workspaceRoot: dir, signal: ctx.signal, fetchImpl: ctx.fetchImpl,
      ...(service?.whileReady === undefined ? {} : { whileReady: () => service.whileReady!(uiServiceUrl(args.ready!)) }),
    });
    const runOk = out.ready && out.requests.every((q) => q.ok);
    return finish(
      { ...common, commandLine: out.commandLine, exitCode: out.exitCode, timedOut: out.timedOut, ready: out.ready, readyMs: out.readyMs, requests: out.requests, stdoutTail: out.stdoutTail, stderrTail: out.stderrTail, ...(out.readyError === undefined ? {} : { error: out.readyError }) },
      { kind: "service", exitCode: out.exitCode, timedOut: out.timedOut, stdout: out.stdout, stderr: out.stderr, requests: out.requests },
      args.checks, runOk, started,
    );
  }
  const launch =
    ctx.launchBrowser ??
    defaultBrowserLauncher(ctx.config ?? { browser: getConfig().browser });
  if (args.start === undefined) {
    const out = await runPageKind(args, { cwd, signal: ctx.signal, launch, ...(ctx.screenshots === undefined ? {} : { shots: ctx.screenshots }) });
    return finishPage(common, out, {}, args, started);
  }
  // The page is served by its own server: the browser opens it only once
  // the server is ready, and the server stays up until the page run ends.
  const held: { page?: PageRunOutcome } = {};
  const server = await runServiceKind(args, {
    cwd,
    workspaceRoot: dir,
    signal: ctx.signal,
    fetchImpl: ctx.fetchImpl,
    whileReady: async () => {
      held.page = await runPageKind(args, { cwd, signal: ctx.signal, launch, ...(ctx.screenshots === undefined ? {} : { shots: ctx.screenshots }) });
    },
  });
  const serverFields = {
    commandLine: server.commandLine,
    exitCode: server.exitCode,
    timedOut: server.timedOut,
    ready: server.ready,
    readyMs: server.readyMs,
    stdoutTail: server.stdoutTail,
    stderrTail: server.stderrTail,
  };
  const page = held.page;
  if (page === undefined) {
    const error = server.readyError ?? "the page server was not ready";
    return finish(
      { ...common, ...serverFields, error: `page server: ${error}` },
      { kind: "page", errors: [], consoleErrors: [], missingSelectors: [], probes: {} },
      args.checks, false, started,
    );
  }
  return finishPage(common, page, serverFields, args, started);
}

function finishPage(
  common: { kind: VerifyRunKind; isolated: boolean },
  out: PageRunOutcome,
  extra: Partial<VerifyRunResult>,
  args: VerifyRunArgs,
  started: number,
): VerifyRunResult {
  // A game spec over a page with no `window.__game` is a failed run even
  // without checks: the brief requires the API.
  const runOk = out.launched && out.loaded && out.errors.length === 0 && out.consoleErrors.length === 0 && out.games?.missingApi === undefined;
  const games = out.games === undefined ? {} : { games: out.games };
  const shots = {
    ...(out.screenshots === undefined ? {} : { screenshots: out.screenshots }),
    ...(out.screenshotErrors === undefined ? {} : { screenshotErrors: out.screenshotErrors }),
  };
  const warningCount = out.consoleWarnings.length;
  return finish(
    { ...common, ...extra, ...(warningCount > 0 ? { warningCount } : {}), errors: out.errors, consoleErrors: out.consoleErrors, consoleWarnings: out.consoleWarnings, requestFailures: out.requestFailures, missingSelectors: out.missingSelectors, probes: out.probes, ...games, ...shots, ...(out.error === undefined ? {} : { error: out.error }) },
    { kind: "page", errors: out.errors, consoleErrors: out.consoleErrors, missingSelectors: out.missingSelectors, probes: out.probes, ...games },
    args.checks, runOk, started,
  );
}

/** A completed executor remains evidence even if cancellation aborts its subsequent integrity observation. */
function cancelledExecution(result: VerifyRunResult, args: VerifyRunArgs, started: number): VerifyRunResult {
  const { ok: _ok, summary: _summary, checks: _checks, durationMs: _durationMs, ...fields } = result;
  const error = `verification cancelled during execution${fields.error === undefined ? "" : ` (${fields.error})`}`;
  return finish({ ...fields, error, errorCode: "cancelled", aborted: true }, { kind: args.kind }, args.checks, false, started);
}

/** Run one spec against a throwaway copy of `ctx.workingDir`. */
export async function runVerify(
  rawArgs: VerifyRunArgs | Record<string, unknown>,
  ctx: VerifyRunContext,
  service?: ServiceVerification,
): Promise<VerifyRunResult> {
  const execution = (rawArgs as { [VERIFY_TOOL_EXECUTION]?: ToolExecutionContext })[VERIFY_TOOL_EXECUTION];
  return execution === undefined ? runVerifyExecution(rawArgs, ctx, service)
    : runInToolExecution(execution, () => runVerifyExecution(rawArgs, ctx, service));
}
async function runVerifyExecution(
  rawArgs: VerifyRunArgs | Record<string, unknown>, ctx: VerifyRunContext, service?: ServiceVerification,
): Promise<VerifyRunResult> {
  const started = Date.now();
  const parsed = parseVerifyRunArgs(rawArgs as Record<string, unknown>);
  const args = parsed.service === undefined ? parsed : { ...parsed, url: service?.url };
  const detector = (rawArgs as { readonly [APPROVED_IMPECCABLE]?: ApprovedImpeccable })[APPROVED_IMPECCABLE];
  const approveResearch = args.network ? (rawArgs as { readonly [APPROVE_RESEARCH_LINKS]?: ResearchApproval })[APPROVE_RESEARCH_LINKS] : undefined;
  const failed = (error: string, errorCode: VerifyRunResult["errorCode"], isolated = false): VerifyRunResult =>
    finish({ kind: args.kind, isolated, error, ...((args.kind === "ui" || isArtifactKind(args.kind)) && errorCode !== "cancelled" ? { artifactStatus: "uncheckable" as const } : {}), ...(errorCode === undefined ? {} : { errorCode }) }, { kind: args.kind }, args.checks, false, started);
  if (ctx.signal?.aborted) return failed("verification cancelled before execution", "cancelled");
  if (args.service !== undefined && (service?.url === undefined || service.url !== detector?.serviceUrl)) {
    return failed(uiVerificationUnavailable(rawArgs as Record<string, unknown>) ?? "the approved UI service was not ready in this batch", undefined);
  }
  if (args.kind === "ui" && detector === undefined) {
    const unavailable = uiVerificationUnavailable(rawArgs as Record<string, unknown>);
    return failed(unavailable ?? ((args.url !== undefined || isImpeccableMarkup(args.path!)) ? "impeccable is not installed" :
      "impeccable scans markup: specify the file that uses this CSS or script"), undefined);
  }
  if (args.kind === "ui" && args.url !== undefined && ctx.inputIntegrity === undefined) {
    try {
      const scratch = await mkdtemp(join(tmpdir(), "atag-verify-rendered-ui-"));
      try {
        const result = await runInWorkspace({ ...args, cwd: undefined }, scratch, false, ctx, started, detector);
        return ctx.signal?.aborted ? cancelledExecution(result, args, started) : result;
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error), ctx.signal?.aborted ? "cancelled" : undefined);
    }
  }
  // File checks snapshot the approved regular file. An integrity-tracked
  // contract check first observes the files in the private workspace copy.
  if (args.kind === "files" || (isArtifactKind(args.kind) && ctx.inputIntegrity === undefined)) {
    try {
      // Metadata-only file checks can observe the frozen source directly.
      const complete = await ctx.inputIntegrity?.begin(ctx.workingDir, ctx.signal ?? new AbortController().signal);
      const result = await runInWorkspace(args, ctx.workingDir, true, ctx, started, undefined, approveResearch);
      await complete?.();
      return ctx.signal?.aborted ? cancelledExecution(result, args, started) : result;
    } catch (error) {
      return failed(error instanceof Error ? error.message : "uncheckable artifact", ctx.signal?.aborted ? "cancelled" : undefined);
    }
  }
  let workspace: VerifyWorkspace | undefined;
  let result: VerifyRunResult;
  let executionResult: VerifyRunResult | undefined;
  try {
    if (readOsSandboxSettings().mode === "workspace") {
      const source = await realpath(ctx.workingDir).catch(() => resolve(ctx.workingDir));
      const state = ctx.config?.paths?.stateDir ?? resolveStateDir();
      const protectedPaths = await Promise.all([
        realpath(state).catch(() => resolve(state)),
        ...getStateSecretPaths(getConfig().paths).map(path => realpath(path).catch(() => null)),
      ]);
      const copiesProtectedPath = protectedPaths.some(path => {
        if (path === null) return false;
        const offset = relative(source, path);
        return !isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`);
      });
      if (copiesProtectedPath) {
        throw new Error("Safe Mode: verify.run cannot copy a working directory that contains protected agent state.");
      }
    }
    const maxBytes = ctx.config?.tools?.verify?.maxCopyBytes;
    workspace = await (ctx.workspace ?? ((dir: string) => createVerifyWorkspace(dir, {
      ...(maxBytes === undefined ? {} : { maxBytes }),
      ...(ctx.inputIntegrity?.paths === undefined ? {} : { privatePaths: ctx.inputIntegrity.paths }),
    })))(ctx.workingDir);
    if (ctx.signal?.aborted) {
      result = failed("verification cancelled before execution", "cancelled", workspace.isolated);
    } else if (!workspace.isolated || resolve(workspace.dir) === resolve(ctx.workingDir)) {
      result = failed(`verification not started: ${workspace.error ?? "a private workspace copy is unavailable"}`, "workspace-unavailable");
    } else {
      const completeIntegrity = await ctx.inputIntegrity?.begin(workspace.dir, ctx.signal ?? new AbortController().signal);
      const executionArgs = rebaseVerifyWorkspaceValue(args, ctx.workingDir, workspace.dir);
      result = await runInWorkspace(executionArgs, workspace.dir, true, ctx, started, detector, approveResearch, service);
      executionResult = result;
      await completeIntegrity?.();
      // Executors may settle normally after an abort (a page can skip
      // remaining script steps). Such an incomplete run cannot pass.
      // Keep what it did report: the command line, exit code and output
      // are evidence of what ran before the cancellation landed.
      if (ctx.signal?.aborted) {
        result = cancelledExecution(result, args, started);
      }
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    result = ctx.signal?.aborted && executionResult !== undefined ? cancelledExecution(executionResult, args, started)
      : failed(error, ctx.signal?.aborted ? "cancelled" : workspace === undefined ? "workspace-unavailable" : undefined, workspace?.isolated ?? false);
  }
  try {
    await workspace?.cleanup();
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const warned = { ...result, warningCount: (result.warningCount ?? 0) + 1, cleanupWarning: `could not remove the verification copy ${workspace?.dir ?? ""}: ${error}` };
    result = { ...warned, summary: renderVerifyRunSummary(warned) };
  }
  return result;
}

/** The fan-out contract's checks: every spec in order, `ok` when all are. */
export const runChecks = Object.assign(async function runChecks(
  specs: readonly (VerifyRunArgs | Record<string, unknown>)[],
  ctx: VerifyRunContext,
): Promise<{ ok: boolean; results: VerifyRunResult[] }> {
  const results = new Map<number, VerifyRunResult>();
  const run = async (index: number, service?: ServiceVerification) => {
    const spec = specs[index]!;
    try {
      const target = ctx.screenshotTargetFor?.(index) ?? ctx.screenshots;
      const { screenshotTargetFor: _perSpec, screenshots: _shared, ...rest } = ctx;
      results.set(index, await runVerify(spec, { ...rest, ...(target === undefined ? {} : { screenshots: target }) }, service));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const kind = (typeof spec.kind === "string" ? spec.kind : "command") as VerifyRunKind;
      results.set(index, { ok: false, kind, isolated: true, durationMs: 0, error, summary: `verify.run ${kind}: FAILED\n${error}` });
    }
  };
  for (const [index, spec] of specs.entries()) {
    if (ctx.signal?.aborted) break;
    if (results.has(index)) continue;
    const kind = spec.kind ?? ("type" in spec ? spec.type : undefined);
    const dependents: number[] = [];
    if (kind === "service" && typeof spec.id === "string") {
      for (let next = index + 1; next < specs.length; next++) {
        const candidate = specs[next]!;
        if (candidate.service === spec.id && (candidate as { [APPROVED_IMPECCABLE]?: ApprovedImpeccable })[APPROVED_IMPECCABLE]?.serviceUrl !== undefined) {
          dependents.push(next);
        }
      }
    }
    await run(index, dependents.length === 0 ? undefined : { whileReady: async (url) => {
      for (const next of dependents) {
        if (ctx.signal?.aborted) break;
        await run(next, { url });
      }
    } });
    if (results.get(index)?.ready !== true) {
      for (const next of dependents) results.delete(next);
    }
  }
  const ordered = [...results].sort(([a], [b]) => a - b).map(([, result]) => result);
  return { ok: ordered.length === specs.length && ordered.every(result => result.ok), results: ordered };

}, { supportsInputIntegrity: true as const });

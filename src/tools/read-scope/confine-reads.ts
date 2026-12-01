import { guestReplyPathRefused } from "../conversation/reply-read-paths.js";
import { resolve } from "node:path";
import { checkLocalGitSource } from "./git-local-read-scope.js";
import { isInside } from "../../approval/fanout-scope.js";
import { requireApproval, type DangerousToolOptions } from "../../approval/dangerous-tool.js";
import { compressToolResult, type CompressedToolResult } from "../../compressor/result-compressor.js";
import type { ReadScope } from "../../config/index.js";
import { isFusionWorkerSessionId } from "../../session/fusion-worker-session.js";
import type { ToolContext, ToolDefinition, ToolRegistry } from "../tool-registry.js";
import {
  checkWorkerRead,
  canonical,
  findSessionReadOutside,
  sessionReadRoots,
  workerReadRefusal,
} from "./read-scope.js";
import {
  ReadOutsideApprover,
  readOutsidePrompt,
  shellReadOutsidePrompt,
} from "./read-scope-approval.js";
import {
  findShellPathOutsideScope,
  shellCommandLine,
  type ShellScopeEnv,
} from "./read-scope-shell.js";
import {
  READ_TOOL_TARGETS,
  invalidLocalFileUrlReason,
  invalidReadUrlTarget,
  SHELL_TOOL,
  VERIFY_TOOL,
  verifyRunShellCalls,
} from "./read-scope-targets.js";
import {
  findShellStateSecrets,
  findShellSkillWrites,
  findShellTrustDeletes,
  findStateSecretReads,
  stateSecretReadPrompt,
  stateSecretShellPrompt,
  shellServerKeyMutation,
  type StateSecrets,
} from "./state-secrets.js";

export interface ConfineReadsOptions {
  /** The directories a fusion worker's fan-out may write in. */
  grantedDirs: (sessionId: string) => readonly string[];
  /**
   * The live `agent.readScope`. Read on every call, so a config change
   * takes effect without a restart. Omitted: only fusion workers are
   * confined and the shell is not wrapped — the pre-v67 install
   * (`confineWorkerReads`).
   */
  readScope?: () => ReadScope;
  /**
   * The ladder a read outside the scope asks through (`fs_read_outside`,
   * `read-scope-approval.ts`). Required with `readScope`: the session
   * scope is a question, and a question needs a gate — an install that
   * forgot the gate would silently be a refusal, which is exactly the
   * half-wiring the throw below exists to catch.
   */
  approvals?: DangerousToolOptions;
  /** The shell check's notion of home and platform; a test seam. */
  shellEnv?: ShellScopeEnv;
  /**
   * The agent's own secret files (`state-secrets.ts`). A read-class call
   * targeting one, or a shell command naming one, asks as `state_secret`
   * for every session and whatever `readScope` says. Requires
   * `approvals`; omitted, nothing is checked (embedders, tests).
   */
  stateSecrets?: StateSecrets;
}

export type ReadTargetCheck = (tool: string, args: Record<string, unknown>, ctx: ToolContext, targetTool?: string) => Promise<CompressedToolResult | null>;

/** Registry reads and programmatic local verification use one canonical boundary. */
export function createReadTargetCheck(options: ConfineReadsOptions): ReadTargetCheck {
  if (options.approvals === undefined && (options.readScope !== undefined || options.stateSecrets !== undefined)) throw new Error("read target checks require an approval gate");
  const asker = options.approvals === undefined ? null : new ReadOutsideApprover(options.approvals);
  const secrets = options.stateSecrets ?? null;
  const scoped = () => options.readScope?.() === "working-dir";
  return async (tool, args, ctx, targetTool = tool) => {
    if (targetTool === "reply") {
      const paths = [...(ctx.replyReadPaths ?? []), ...(READ_TOOL_TARGETS.get("reply")?.(args) ?? [])];
      args = { ...args, attachments: paths };
      if (ctx.guest && (guestReplyPathRefused(paths, ctx.workingDir, secrets?.stateDir) ||
          (secrets && findStateSecretReads("reply", args, ctx, secrets).length > 0))) {
        return compressToolResult({ tool, status: "error", output: "A guest cannot attach this file." });
      }
    }
    const invalid = invalidReadUrlTarget(targetTool, args);
    if (invalid !== null) return compressToolResult({
      tool,
      status: "error",
      output: `${tool}: ${invalid.url} ${invalid.why}, so the local file was not opened or read.`,
      details: { url: invalid.url, path: invalid.url, reason: "local_file_refused" },
    });
    const worker = checkWorkerRead(
      targetTool,
      args,
      ctx,
      options.grantedDirs(ctx.sessionId),
    );
    if (worker !== null) return worker;
    // Before the scope: a secret file asks even where reads are
    // unrestricted. Once approved, that file needs no scope question
    // on top for this call (and is not remembered for the next one).
    const secretPaths =
      asker === null || secrets === null
        ? []
        : findStateSecretReads(targetTool, args, ctx, secrets);
    if (asker !== null && secretPaths.length > 0) {
      await asker.confirmStateSecret(
        tool,
        ctx,
        { reason: stateSecretReadPrompt(secretPaths) },
        secretPaths,
      );
    }
    if (asker === null || !scoped()) return null;
    const refusal = await asker.admit(
      tool,
      ctx,
      (roots) =>
        findSessionReadOutside(targetTool, args, ctx, [...roots, ...secretPaths]),
      (path, root) => readOutsidePrompt(path, ctx.workingDir, root),
    );
    return refusal;
  };
}

export type CommandReadCheck = (tool: string, args: Record<string, unknown>, ctx: ToolContext) => Promise<CompressedToolResult | null>;

/** The same pre-exec read/secret boundary for registry tools and programmatic checks. */
export function createCommandReadCheck(options: ConfineReadsOptions): CommandReadCheck {
  if (options.approvals === undefined) {
    if (options.readScope !== undefined || options.stateSecrets !== undefined) throw new Error("command read checks require an approval gate");
    return async () => null;
  }
  const asker = new ReadOutsideApprover(options.approvals);
  const secrets = options.stateSecrets ?? null;
  const scoped = () => options.readScope?.() === "working-dir";
  return async (
    tool: string,
    args: Record<string, unknown>,
    ctx: Parameters<ToolDefinition["run"]>[1],
  ): Promise<CompressedToolResult | null> => {
    // A command naming a secret file asks at every level below full
    // trust, though the shell itself runs unasked from level 4 and a
    // fan-out's directory scope would let it through: neither a level
    // nor a `shell` grant speaks for the agent's keys (ATO-877,
    // ATO-760). A fusion worker's question is refused by its session
    // policy, like any other it cannot have answered.
    const trustDeletes = secrets === null ? [] : findShellTrustDeletes(args, ctx, secrets, options.shellEnv);
    const secretPaths =
      secrets === null
        ? []
        : findShellStateSecrets(args, ctx, secrets, options.shellEnv);
    // A named hooks file can contain sensitive commands while its
    // deletion changes what the agent executes on future calls.
    const hooks = secrets === null ? undefined : resolve(secrets.stateDir, "hooks.json");
    const secretReview = trustDeletes.length === 0 ? secretPaths :
      secretPaths.filter((path) => resolve(path) === hooks);
    if (secretReview.length > 0) {
      const commandLine = shellCommandLine(args);
      const mutatesKey = trustDeletes.length === 0 && secrets !== null && shellServerKeyMutation(args, ctx, secrets, options.shellEnv);
      await asker.confirmStateSecret(
        tool,
        ctx,
        {
          reason: mutatesKey ? "Change a protected server credential" : stateSecretShellPrompt(commandLine, secretReview),
          preview: commandLine,
        },
        secretReview,
        mutatesKey ? "trust_config" : "state_secret",
      );
    }
    const skillWrites = secrets === null || trustDeletes.length > 0 ? [] : findShellSkillWrites(args, ctx, secrets, options.shellEnv);
    if (trustDeletes.length > 0) {
      await asker.confirmStateSecret(tool, ctx, {
        reason: "Delete a protected path or a folder that contains one",
        preview: shellCommandLine(args),
      }, trustDeletes, "trust_config");
    }
    if (skillWrites.length > 0) {
      await asker.confirmStateSecret(tool, ctx, {
        reason: "Change protected installed skills",
        preview: shellCommandLine(args),
      }, skillWrites, "trust_config");
    }
    if (!scoped()) return null;
    if (isFusionWorkerSessionId(ctx.sessionId)) {
      // A worker's world is its task's directories, and there is
      // nobody to ask: the refusal, as for its reads.
      const granted = options.grantedDirs(ctx.sessionId);
      const outside = findShellPathOutsideScope(
        args,
        ctx,
        [ctx.workingDir, ...granted, ...secretPaths, ...skillWrites],
        options.shellEnv,
      );
      return outside === null
        ? null
        : workerReadRefusal(tool, outside, ctx, granted);
    }
    return asker.admit(
      tool,
      ctx,
      (roots) =>
        findShellPathOutsideScope(
          args,
          ctx,
          [...roots, ...secretPaths],
          options.shellEnv,
        ),
      (path, root) =>
        shellReadOutsidePrompt(
          shellCommandLine(args),
          path,
          ctx.workingDir,
          root,
        ),
    );
  };
}

/** Definitions this module produced, so a second install does not wrap twice. */
const CONFINED = new WeakSet<ToolDefinition>();

/** Host-built tools with both canonical read guards need no legacy second wrapper. */
export function markToolReadPolicy(tool: ToolDefinition): ToolDefinition {
  CONFINED.add(tool);
  return tool;
}

/**
 * Wrap every registered read-class tool (and, under a session scope, the
 * shell) so a call is checked before it runs. Call once, after the
 * native tools are registered. Returns the names it confined.
 *
 * Wrapping at the registry rather than inside each tool keeps the rule
 * in one place, and `registry.invoke` is the single path every call —
 * native, batched, or recovered from text — takes. A worker session
 * gets the worker check first (always on, a refusal); then a call that
 * touches one of the agent's own secret files asks as `state_secret`
 * (`state-secrets.ts`, any scope); then, when the scope is
 * `working-dir`, every other session's call outside the roots is asked
 * about, and runs or is refused by the answer.
 */
export function confineReads(
  registry: Pick<ToolRegistry, "has" | "get" | "register">,
  options: ConfineReadsOptions,
): string[] {
  if (options.readScope !== undefined && options.approvals === undefined) {
    throw new Error(
      "confineReads: a session read scope asks through the approval ladder; pass `approvals` with `readScope`",
    );
  }
  if (options.stateSecrets !== undefined && options.approvals === undefined) {
    throw new Error(
      "confineReads: the secret-file guard asks through the approval ladder; pass `approvals` with `stateSecrets`",
    );
  }
  const asker =
    options.approvals === undefined
      ? null
      : new ReadOutsideApprover(options.approvals);
  const confined: string[] = [];
  const checkReadTarget = createReadTargetCheck(options);
  const install = (name: string, run: ToolDefinition["run"]): void => {
    const inner = registry.get(name);
    confined.push(name);
    if (CONFINED.has(inner)) return;
    const wrapped: ToolDefinition = { ...inner, run };
    CONFINED.add(wrapped);
    registry.register(wrapped);
  };

  for (const name of READ_TOOL_TARGETS.keys()) {
    if (!registry.has(name)) continue;
    const inner = registry.get(name);
    install(name, async (args, ctx) => {
      const refusal = await checkReadTarget(name, args, ctx);
      if (refusal !== null) return refusal;
      if (name === "os.git.fetch" || name === "os.git.pull" || name === "os.git.clone") {
        const cache = new Map<string, { unchanged: () => Promise<boolean> }>();
        let inspectionApproved = false, scopeVersion = "";
        return inner.run(args, { ...ctx, checkGitRemoteRead: async (urls, repoRoot) => {
          const pathKey = (path: string): string => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
          const secretFiles = new Set((options.stateSecrets?.files ?? []).flatMap(file => [pathKey(file), pathKey(canonical(resolve(file)))]));
          const currentScope = JSON.stringify([options.readScope?.(), options.grantedDirs(ctx.sessionId), ctx.readRoots, [...secretFiles]]);
          if (scopeVersion !== currentScope) { cache.clear(); scopeVersion = currentScope; }
          for (const url of urls) {
            await checkLocalGitSource(url, repoRoot, async path => {
              const refused = await checkReadTarget(name, { path }, ctx, "os.fs.read");
              if (refused !== null) throw new Error(refused.summary);
            }, { cache, mode: name === "os.git.clone" ? "clone" : "transfer",
              // Each physical directory is admitted before enumeration. Dirent regular files
              // cannot redirect that boundary; links/unknown types always take the full guard.
              checkRegularFile: path => isFusionWorkerSessionId(ctx.sessionId) || secretFiles.has(pathKey(path)) || path.replaceAll("\\", "/").includes("/proc/"),
              approveIncomplete: async () => {
              if (isFusionWorkerSessionId(ctx.sessionId)) throw new Error("A worker cannot accept an incomplete local Git inspection");
              if (options.readScope?.() !== "working-dir" || inspectionApproved) return;
              if (options.approvals === undefined) throw new Error("Incomplete local Git inspection requires operator approval");
              await requireApproval({ ...options.approvals, approvalRequired: true }, {
                sessionId: ctx.sessionId, tool: name, category: "fs_read_outside",
                reason: "Local Git inspection exceeds 200000 entries or its depth limit. Allow this entire Git operation to read incompletely inspected local sources, potentially through links outside the read scope? This grants no lasting read root.",
                affectedResources: [...urls],
              }, ctx.signal);
              inspectionApproved = true;
            } });
          }
          await ctx.checkGitRemoteRead?.(urls, repoRoot);
        } });
      }
      return inner.run(args, ctx);
    });
  }

  if (asker !== null) {
    const checkCommand = createCommandReadCheck(options);
    const commandTools: [string, (args: Record<string, unknown>, workingDir: string) => Record<string, unknown>[]][] = [
      [SHELL_TOOL, (args) => [args]],
      // Its copy of the workspace takes the writes, not the reads: `cat`
      // of an absolute path works there, and the output comes back.
      [VERIFY_TOOL, verifyRunShellCalls],
    ];
    for (const [name, callsOf] of commandTools) {
      if (!registry.has(name)) continue;
      const inner = registry.get(name);
      install(name, async (args, ctx) => {
        for (const call of callsOf(args, ctx.workingDir)) {
          const cwd = name === VERIFY_TOOL && typeof call.cwd === "string" ? resolve(ctx.workingDir, call.cwd) : ctx.workingDir;
          if (name === VERIFY_TOOL && !isInside(resolve(ctx.workingDir), cwd)) return compressToolResult({ tool: name, status: "error", output: "verify.run: cwd must stay inside the working directory" });
          const commandContext = cwd === ctx.workingDir ? ctx : { ...ctx, workingDir: cwd, readRoots: [ctx.workingDir, ...(ctx.readRoots ?? [])] };
          // cwd was consumed into this context. Keeping the relative field
          // would make the shared scanners resolve it a second time.
          const checkedCall = name === VERIFY_TOOL ? { ...call, cwd: undefined } : call;
          const refusal = await checkCommand(name, checkedCall, commandContext);
          if (refusal !== null) return refusal;
        }
        return inner.run(args, ctx);
      });
    }
  }
  return confined;
}

/** The browser tool whose `url` names a local page as a read target. */
const LOCAL_PAGE_TOOL = "browser.navigate";

/**
 * The read-scope check for a browser page that LANDED on a local file
 * (`BrowserDomainPolicy.localPages`): a redirect or a click the requested
 * URL never named. Built from the same options as `confineReads`, so it
 * sees the same worker scope, secret files, `agent.readScope` and the
 * directories approved so far. It never asks — mid-click there is no
 * call left to put the question to — and the browser refuses the page.
 */
export function localPageCheck(
  options: ConfineReadsOptions,
): (url: string, ctx: Pick<ToolContext, "sessionId" | "workingDir" | "readRoots">) => string | null {
  return (url, ctx) => {
    const invalid = invalidLocalFileUrlReason(url);
    if (invalid !== null) return invalid;
    const args = { url };
    if (checkWorkerRead(LOCAL_PAGE_TOOL, args, ctx, options.grantedDirs(ctx.sessionId)) !== null) {
      return "is outside this worker's directories";
    }
    if (
      options.stateSecrets !== undefined &&
      findStateSecretReads(LOCAL_PAGE_TOOL, args, ctx, options.stateSecrets).length > 0
    ) {
      return "is one of the agent's own secret files";
    }
    if (options.readScope?.() !== "working-dir" || options.approvals === undefined) return null;
    const roots = [
      ...sessionReadRoots(ctx),
      ...options.approvals.approvals.readScopeGrants.rootsFor(ctx.sessionId),
    ];
    return findSessionReadOutside(LOCAL_PAGE_TOOL, args, ctx, roots) === null
      ? null
      : `is outside the read scope (the working directory ${ctx.workingDir} and the paths approved this session)`;
  };
}

/**
 * The fusion-only install: workers confined to their working directory
 * and fan-out scope, every other session untouched, the shell not
 * wrapped. Kept for callers that want exactly that; the runtime installs
 * `confineReads` with the live `agent.readScope` and the ladder instead.
 */
export function confineWorkerReads(
  registry: Pick<ToolRegistry, "has" | "get" | "register">,
  options: { grantedDirs: (sessionId: string) => readonly string[] },
): string[] {
  return confineReads(registry, { grantedDirs: options.grantedDirs });
}

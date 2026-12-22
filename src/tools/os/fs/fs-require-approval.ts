import { dirname, resolve } from "node:path";
import {
  requireApproval,
  savedRuleOverridesScope,
  type DangerousToolOptions,
} from "../../../approval/dangerous-tool.js";
import type { ApprovalCategory } from "../../../approval/approval-level.js";
import { getProjectApprovalRulesPath } from "../../../approval/approval-rules-store.js";
import {
  categorizeFsMutation,
  type FsMutationKind,
} from "./fs-approval-scope.js";
import type { DeclaredInputsRegistry } from "./fs-declared-inputs.js";
import type { FileRestoreStore } from "./fs-restore-store.js";
import type { LspDiagnostics } from "./lsp/index.js";
import { activePolicy } from "../../../policy/policy-active.js";
import { checkPolicyMutation } from "../../../policy/policy-mutations.js";

/**
 * `DangerousToolOptions` plus the injected trust-config surface every
 * filesystem-mutating tool needs. The bootstrap resolves the paths once
 * (`getTrustConfigPaths` in `src/config/config-file.ts`) and passes them
 * through `registerOsTools` into each fs tool factory; the tools never
 * read `getConfig()` themselves.
 */
export interface FsDangerousToolOptions extends DangerousToolOptions {
  /**
   * Absolute paths of the agent's trust config (`config.json`, `.env`).
   * Undefined / empty disables the trust-config guard. Injected — never
   * derived inside the tools layer.
   */
  trustConfigPaths?: readonly string[];
  /**
   * Where a replaced user file's previous content is kept — shared by
   * every session on the same working directory — and which files each
   * session created (`fs-replace-guard.ts`). Built by `registerOsTools`
   * from `stateDir`; omitted (embedders, tests) turns the replace guard
   * off and leaves `os.fs.restore` with nothing to restore.
   */
  restore?: FileRestoreStore;
  /**
   * The operator's request behind the turn now running on a session —
   * the record `executeTurn` keeps for the workers' briefs — read by
   * `os.fs.write` to tell an input the request names from any other
   * file (`fs-input-guard.ts`). Omitted (embedders, tests) turns that
   * refusal off; the F36 guard is unaffected.
   */
  resolveOriginalRequest?: (sessionId: string) => string | undefined;
  /**
   * The agent's reply just before the user's message that started the
   * turn now running on a session (a worker's: its parent's), read by
   * `os.fs.write` so a plain yes to "Replace sales.csv?" replaces that
   * file (ATO-860). Omitted: only the user's own words lift the refusal.
   */
  resolvePreviousReply?: (sessionId: string) => string | undefined;
  /**
   * The files a fan-out's contract declared as inputs for a worker
   * session (`fs-declared-inputs.ts`), which `os.fs.write` never
   * replaces. Omitted declares nothing.
   */
  declaredInputs?: Pick<DeclaredInputsRegistry, "inputsOf">;
  /**
   * Language-server diagnostics after a write, edit or patch (ATO-503,
   * `lsp/`): the errors the change added, appended to the parse
   * warning. Built by `registerOsTools` only when `tools.lsp.enabled`;
   * omitted (the default, embedders, tests) says nothing.
   */
  lspDiagnostics?: Pick<LspDiagnostics, "diagnoseChange">;
}

/**
 * Everything a filesystem mutation needs to route itself through the
 * approval gate. Deliberately carries the scope inputs (`workingDir`,
 * `trustConfigPaths`) next to the prompt copy so a call site cannot
 * half-wire the ladder — categorisation and the gate call happen together
 * or not at all.
 */
export interface FsApprovalRequest {
  /**
   * Which mutation this is. Selects the categorisation branch:
   *  - `write` (os.fs.write / edit / patch) → workspace / home / other,
   *    or `trust_config` when a target is the agent's own config / `.env`.
   *  - `trash` (os.fs.trash) → `fs_trash` inside workspace or home,
   *    `trust_config` on a config / `.env` target, else `other`.
   *  - `extract` (os.fs.archive.extract) → `fs_write_home` inside
   *    workspace or home (extraction lands at level 3, not 2), else
   *    `other`; `trust_config` when `destDir` is inside a trusted
   *    directory or holds a trust path.
   */
  kind: FsMutationKind;
  /**
   * Absolute target path(s). For `extract` this is the single `destDir`;
   * for the others it is every file the call would touch. The weakest
   * scope wins, and a single trust-config match makes the whole call
   * `trust_config` (see `categorizeFsMutation`).
   */
  paths: readonly string[];
  /** Exact changed entries when the scope path is broader (archives and Git). */
  policyPaths?: readonly string[];
  /** Directory entries, including directories not created yet. */
  policyDirectories?: readonly string[];
  /** Source-to-destination mapping for directory descendants in a move. */
  policyMoves?: readonly { from: string; to: string }[];
  sessionId: string;
  tool: string;
  reason: string;
  preview?: string;
  /** Content-specific replacement, even inside a previously approved scope. */
  oneShot?: true;
  affectedResources?: string[];
  /** Session working directory — the workspace root for scope resolution. */
  workingDir: string;
  /**
   * Absolute paths of the agent's trust surface (`config.json`, `.env`),
   * injected from the bootstrap. Omitted / empty disables the guard.
   * Never re-derived inside the tools layer.
   */
  trustConfigPaths?: readonly string[];
  /**
   * Absolute path the operator may retarget from the prompt. Set only
   * by `os.fs.write`, whose destination is a free choice; an edit or a
   * patch acts on a file the model picked for a reason, so redirecting
   * those would be nonsense rather than a feature.
   */
  redirectablePath?: string;
  /**
   * Named changed files for same-turn refusal and workspace turn grants.
   * Write supplies create/append/replace targets; patch supplies every
   * changed file. Broader operations may omit this when they cannot
   * identify the actual files from their directory scope.
   */
  targetPaths?: readonly string[];
  /**
   * The directories an "allow in this chat" for an `other` (outside home)
   * request covers. Default: each path's parent, or the destination
   * itself for `extract`. Set by the git verbs to their repository.
   */
  grantDirs?: readonly string[];
}

/**
 * The session-grant key of an `other` filesystem request: the tool and
 * the directories it touches, so "allow in this chat" for one trash
 * outside home covers that directory, never every later path for the
 * tool (the gate's key-less `other` fallback is per tool only).
 */
export function fsOtherGrantKey(
  tool: string,
  kind: FsMutationKind,
  paths: readonly string[],
  grantDirs?: readonly string[],
): string {
  const dirs =
    grantDirs ??
    paths.map((path) => (kind === "extract" ? resolve(path) : dirname(resolve(path))));
  const unique = [...new Set(dirs.map((dir) => resolve(dir)))].sort();
  return `${tool}@${unique.join(", ")}`;
}

/**
 * What the funnel reports back once a request survives the gate.
 */
export interface FsApprovalOutcome {
  /**
   * The category the operator actually approved. Callers that accept a
   * retarget compare it against the new path's category: an equal rung
   * needs no second prompt, a different one does.
   */
  category: ApprovalCategory;
  /** Raw retarget as typed, when the operator supplied one. */
  pathOverride?: string;
}

/**
 * Single funnel every fs-mutation tool routes its approval through. It
 * categorises the mutation (scope + trust-config guard) and hands the
 * result to the shared `requireApproval`, so the ladder wiring lives in
 * one place: a new mutate-tool calls this and cannot forget the
 * `trust_config` guard or classify against the wrong scope inputs.
 *
 * Categorisation reads the filesystem (realpath / lstat) and there is an
 * await before the tool's actual write, so a TOCTOU window exists in
 * principle (a symlink swapped in between here and the write could
 * redirect it). Not exploitable under the strictly-sequential agent loop
 * — nothing else in the session runs between the two — but a future with
 * intra-turn parallelism must re-categorise (or open with `O_NOFOLLOW` +
 * recheck) right before writing rather than trusting this verdict.
 */
export async function requireFsApproval(
  options: DangerousToolOptions,
  request: FsApprovalRequest,
  signal: AbortSignal,
): Promise<FsApprovalOutcome> {
  const mutation = checkPolicyMutation(activePolicy(), request.tool, request.policyPaths ?? request.paths, request.workingDir,
    request.policyDirectories ?? (request.kind === "extract" ? request.paths : []), request.policyMoves);
  if (mutation.refusal !== null) throw new Error(mutation.refusal);
  // The project's saved rules live in the workspace, but editing them
  // changes what the agent may do next. An extract never matches by file
  // (its one path is the destination), so the extract tool passes the
  // rules file itself when the archive contains it.
  const trustConfigPaths =
    request.kind === "extract"
      ? request.trustConfigPaths
      : [
          ...(request.trustConfigPaths ?? []),
          getProjectApprovalRulesPath(request.workingDir),
        ];
  const category = await categorizeFsMutation(request.kind, request.paths, {
    workingDir: request.workingDir,
    ...(trustConfigPaths !== undefined ? { trustConfigPaths } : {}),
  });
  // A fan-out the operator authorised once covers every write its
  // workers make inside the directory that prompt named — except the
  // agent's own trust surface. `trust_config` is never grantable by any
  // other route either (`GRANTABLE_CATEGORY`), and a fan-out whose scope
  // happens to contain `config.json` or `.env` must not become the way
  // around that: the operator approved a directory of work, not a
  // change to what the agent is allowed to do next.
  //
  // Nor a file the user declined this turn: a worker writing it under
  // the fan-out's yes would be the way round their no, so that call goes
  // to the gate, which refuses it (`ApprovalGate.hasDeclinedTarget`).
  //
  // Nor a call a saved deny or ask rule covers: the scope speaks for a
  // directory, the rule for this action.
  const targetPaths = request.targetPaths ?? [];
  if (
    category !== "trust_config" &&
    !request.oneShot && !mutation.ask &&
    options.approvals.fanoutScopes.allows(request.sessionId, request.paths) &&
    !(
      options.approvals.hasDeclinedTarget?.({
        sessionId: request.sessionId,
        tool: request.tool,
        category,
        targetPaths: [...targetPaths],
      }) ?? false
    ) &&
    !savedRuleOverridesScope(options.approvals, {
      sessionId: request.sessionId,
      tool: request.tool,
      category,
      targetPaths: [...targetPaths],
      ...(request.affectedResources !== undefined
        ? { affectedResources: request.affectedResources }
        : {}),
      workdir: request.workingDir,
    })
  ) {
    return { category };
  }
  const outcome = await requireApproval(
    mutation.ask || request.oneShot ? { ...options, approvalRequired: true } : options,
    {
      sessionId: request.sessionId,
      tool: request.tool,
      category,
      workdir: request.workingDir,
      ...(category === "other"
        ? {
            grantKey: fsOtherGrantKey(
              request.tool,
              request.kind,
              request.paths,
              request.grantDirs,
            ),
          }
        : {}),
      reason: request.reason,
      ...(request.oneShot ? { askEveryLevel: true as const } : {}),
      ...(request.preview !== undefined ? { preview: request.preview } : {}),
      ...(request.affectedResources !== undefined
        ? { affectedResources: request.affectedResources }
        : {}),
      ...(request.redirectablePath !== undefined
        ? { redirectablePath: request.redirectablePath }
        : {}),
      targetPaths,
    },
    signal,
    mutation.ask || request.oneShot ? true : undefined,
  );
  return {
    category,
    ...(outcome.pathOverride !== undefined
      ? { pathOverride: outcome.pathOverride }
      : {}),
  };
}

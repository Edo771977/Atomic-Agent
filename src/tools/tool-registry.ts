import { hash } from "node:crypto";
import { isHeadRead, localReadPreview } from "./local-read-preview.js";
import { resolveReplyReadPaths } from "./conversation/reply-read-paths.js";
import { statSync } from "node:fs";
import type { CompressedToolResult } from "../compressor/result-compressor.js";
import { compressToolResult, fullToolResult } from "../compressor/result-compressor.js";
import { readArgumentAliases, withAliasNote } from "./argument-aliases.js";
import { recoverMissingShellCmd, type RecoveredShellCmd } from "./os/shell/recover-missing-cmd.js";
import { classifyShellCall } from "./os/shell/shell-job-calls.js";
import { coerceToolArgs } from "./coerce-tool-args.js";
import { resolveVisionReadPaths, type VisionReadFile } from "./vision/read-paths.js";
import { resolveUserPath } from "./os/expand-home.js";
import { markUntrustedResult, type UntrustedOutputBudget } from "./untrusted-tool-output.js";
import {
  maskErrorSecrets,
  maskResultSecrets,
  UNMASKED_TOOLS,
} from "./tool-output-secrets.js";
import {
  knownSecretsFromEnv,
  maskSecrets,
  type KnownSecret,
} from "../error-reporting/secret-detector.js";
import { EgressNotAllowedError, isNetworkedResearch } from "./tool-egress.js";
import type { ToolRole } from "./tool-roles.js";
import type { FileReadVersions } from "./os/fs/fs-read-freshness.js";
import { fileStem, type ToolOutputSpill } from "./tool-output-spill.js";
import { activePolicy } from "../policy/policy-active.js";
import { policyCallRefusal, createPolicyEvaluation } from "../policy/policy-enforce.js";
import type { ResolvedModelMode } from "../llm/model-mode.js";

export interface ToolContext {
  /** Registry-owned current credential masker for tools that truncate source content. */
  documentScope?: object;
  /** Guaranteed local share before file coverage is recorded. */
  readCharCap?: number;
  documentMaskVersion?: () => string;
  maskToolOutput?: (text: string) => string;
  /** Installed by read-scope decoration; checks resolved fetch/pull/clone sources before transfer. */
  checkGitRemoteRead?: (urls: readonly string[], repoRoot: string) => Promise<void>;
  /** Trusted channel adapter flag. Guest calls cannot use the web fetch browser fallback. */
  guest?: boolean;
  /** Original spellings are checked alongside the real attachment destinations. */
  replyReadPaths?: readonly string[];
  /** Internal dispatch-only identities of image files admitted through real paths. */
  visionReadFiles?: ReadonlyMap<string, VisionReadFile | null>;
  /** Original command form for approval and result notices after dispatch normalized its argv. */
  recoveredShellCmd?: RecoveredShellCmd;
  /** Internal, fresh for this invocation; never a saved grant or session decision. */
  organizationPolicy?: ReturnType<typeof createPolicyEvaluation>;
  workspaceSkills?: import("../skills/workspace-skills.js").WorkspaceSkills;
  modelMode?: "local" | "cloud";
  /** A legacy deduction is not an explicit local-only choice. */
  modelModeSource?: ResolvedModelMode["source"];
  /**
   * Context window (tokens) of the model serving this step, when known.
   * `browser.*` picks its page view and size from it (ATO-956).
   */
  contextWindowTokens?: number;
  /** Working directory for OS tools and relative path resolution. */
  workingDir: string;
  sessionId: string;
  /** Opaque birth of the owning turn; never an LLM argument or a fresh lookup. */
  sessionBirthId?: string;
  stepIndex: number;
  signal: AbortSignal;
  /** Host-only receipt capability for this builtin invocation; never tool args. */
  officePublication?: import("./os/office/office-publication.js").OfficePublicationCall;
  /** Host-only recipient of admitted, credential-masked crawl text. Never tool arguments. */
  collectCrawlEvidence?: (page: import("./os/web/web-crawl-args.js").CrawlEvidence) => void;
  /**
   * The turn's tool role (`tool-roles.ts`), when the step knows it.
   * `tool.view` reads it to tell a tool that is already described in
   * full for this role (nothing to load) from one outside the role
   * (load it). Absent ⇒ `full`.
   */
  toolRole?: ToolRole;
  /** Turn admission policy, also applied to discovery targets by tool.view. */
  toolFilter?: (name: string) => boolean;
  /**
   * Absolute paths the user named in this session's own messages
   * (`userNamedPaths`, `src/tools/read-scope/`), recomputed by the step
   * from the transcript. Under `agent.readScope: "working-dir"` a read
   * may go under any of these as well as under `workingDir`. Absent ⇒
   * nothing named.
   */
  readRoots?: readonly string[];
  /**
   * This session's texts that may vouch for a name the user gave —
   * their own messages (`groundingTextsOf`, `src/memory/name-grounding.ts`),
   * recomputed by the step from the transcript. `memory.profile.set`
   * checks a name against them before writing one (ATO-200). Absent ⇒
   * the step did not compute them; the tool then relies on the stored
   * sessions alone.
   */
  userGroundingTexts?: readonly string[];
  /**
   * True when the call runs in an incognito chat (ATO-586): memory write
   * tools refuse (`tools/memory/incognito-guard.ts`) and no full output
   * is spilled to a file. Absent otherwise.
   */
  incognito?: boolean;
  /**
   * The provider id this step's completions are pinned to
   * (`StepDependencies.providerId` — a fusion worker runs on the local
   * leg). Absent ⇒ the step runs on the active text provider. Read by
   * tools that call a model themselves (`vision.describe`) so they talk
   * to the provider serving the step, not the one active at boot.
   */
  providerId?: string;
  /** Model selected for the serving turn, including pinned workers. */
  model?: string;
  /**
   * What `os.fs.read` last saw of each file this turn, so `os.fs.write`,
   * `os.fs.edit` and `os.fs.patch` can say when their target changed
   * since (`fs-read-freshness.ts`, ATO-659). Absent ⇒ no notice.
   */
  fileVersions?: FileReadVersions;
  /**
   * The session's fusion project as this step started (issue #39,
   * `SessionState.project`): `fusion.delegate` enforces its gate at
   * dispatch. Absent: the session has none.
   */
  project?: import("../session/session-project.js").ProjectState;
  /** Validated reference to the loaded folder project. Consumers apply their own incognito policy. */
  projectRef?: Pick<import("../session/session-project-store.js").SessionProjectRef, "folder" | "id">;
}

export interface ToolDefinition {
  name: string;
  description: string;
  readonly: boolean;
  /**
   * Set when the result carries text from outside (a web page, an MCP
   * server): a short label naming the source. The registry then
   * neutralises chat-template markers in the summary and frames it as
   * data, not instructions (`untrusted-tool-output.ts`).
   */
  untrustedOutput?: string;
  /** Applied after credential masking and complete untrusted framing, before promotion/spill. */
  untrustedOutputBudget?: UntrustedOutputBudget;
  /**
   * Set when the result carries outside text the tool already frames
   * itself (the mail inbox): the source label. The registry does not frame
   * it again, but reports it like `untrustedOutput` to
   * `ToolRegistryOptions.onUntrustedOutput` (ATO-618).
   */
  externalSource?: string;
  run: (
    args: Record<string, unknown>,
    ctx: ToolContext,
  ) => Promise<CompressedToolResult>;
}

export class ToolNotFoundError extends Error {
  constructor(name: string) {
    super(`tool not registered: ${name}`);
    this.name = "ToolNotFoundError";
  }
}

/**
 * Tool registry: the agent loop calls `invoke()` and the registry takes
 * care of dispatch. Individual tools live in their own files and are
 * registered explicitly (no dynamic discovery).
 */
export interface ToolRegistryOptions {
  /**
   * Saves the complete output of a clipped local result to a file and
   * puts the path in the summary (`tool-output-spill.ts`, ATO-663).
   * Absent ⇒ local results stay as the tool returned them.
   */
  outputSpill?: Pick<ToolOutputSpill, "spill"> &
    Partial<Pick<ToolOutputSpill, "spilledToolStem">>;
  /**
   * Exact secret values to mask in every tool result, read on each call
   * so a key added mid-session is covered (`tool-output-secrets.ts`,
   * ATO-1077). Shape-based masking applies regardless. Absent ⇒ the
   * secret-looking variables of `process.env`, which carries the agent's
   * `.env`.
   */
  knownSecrets?: () => readonly KnownSecret[];
  /**
   * Told each time a tool returns outside text on a session: the tool's
   * `untrustedOutput` or `externalSource` label, or the label of the
   * untrusted tool whose spill file `os.fs.read` read back. The approval
   * gate uses it to hold risky silent approvals for the rest of the turn
   * (`approval/untrusted-taint.ts`, ATO-618). Absent ⇒ nobody is told.
   */
  onUntrustedOutput?: (sessionId: string, source: string) => void;
  /**
   * A refusal decided before a call runs, or `null` to let it run: the
   * per-folder egress constraint (`tool-egress.ts`, issue #33). The batch
   * scheduler asks it (`refusalBeforeDispatch`) before hooks and the
   * approval ledger, and `invoke` asks again as a backstop, so a refused
   * call never prompts and never sends. Absent ⇒ nothing is refused here.
   */
  dispatchGuard?: (
    name: string,
    args: Record<string, unknown>,
    ctx: Pick<ToolContext, "sessionId" | "workingDir">,
  ) => Error | null;
  /**
   * Told before a tool runs, with the arguments it will run with. The
   * runtime sets the read taint of per-folder provider constraints here
   * (`runtime/session-read-taint.ts`, issue #33): a read inside a
   * constrained folder narrows the session's provider policy before the
   * content exists. A throw refuses the call. Absent ⇒ nobody is told.
   */
  onDispatch?: (name: string, args: Record<string, unknown>, ctx: ToolContext) => void;
  /**
   * Runs before every call that passed the guards above, with the arguments the tool will get. The
   * runtime saves what a file tool is about to change here
   * (`fs-checkpoint-targets.ts`, ATO-1056). It must not throw; a throw
   * is ignored and the call goes ahead. Absent => nothing runs.
   */
  beforeInvoke?: (
    name: string,
    args: Record<string, unknown>,
    ctx: ToolContext,
  ) => Promise<void>;
}

function recoveredShellCall(name: string, args: Record<string, unknown>) {
  if (name !== "os.shell.run" || classifyShellCall(args).kind !== "cmd") return null;
  const command = recoverMissingShellCmd(args);
  return command ? { command, args: { ...args, cmd: command.cmd, args: command.args } } : null;
}

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly outputSpill:
    | (Pick<ToolOutputSpill, "spill"> & Partial<Pick<ToolOutputSpill, "spilledToolStem">>)
    | undefined;
  private readonly knownSecrets: () => readonly KnownSecret[];
  private readonly onUntrustedOutput: ToolRegistryOptions["onUntrustedOutput"];
  private readonly dispatchGuard: ToolRegistryOptions["dispatchGuard"];
  private readonly onDispatch: ToolRegistryOptions["onDispatch"];
  private readonly beforeInvoke: ToolRegistryOptions["beforeInvoke"];

  constructor(options: ToolRegistryOptions = {}) {
    this.dispatchGuard = options.dispatchGuard;
    this.outputSpill = options.outputSpill;
    this.knownSecrets = options.knownSecrets ?? (() => knownSecretsFromEnv());
    this.onUntrustedOutput = options.onUntrustedOutput;
    this.onDispatch = options.onDispatch;
    this.beforeInvoke = options.beforeInvoke;
  }

  register(definition: ToolDefinition): void {
    this.tools.set(definition.name, definition);
  }

  /**
   * Remove a tool by name. Returns `true` when a tool was actually
   * unregistered, `false` when the name was not known. Used by the
   * MCP manager to detach a server's tools cleanly on stop /
   * restart — the static native tools never call this.
   */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  get(name: string): ToolDefinition {
    const tool = this.tools.get(name);
    if (!tool) throw new ToolNotFoundError(name);
    return tool;
  }

  /**
   * The refusal `dispatchGuard` gives `name` with `args`, or `null` when
   * the call may run. For a caller that runs a tool's work outside the
   * registry under the same rule (contract checks are `verify.run`
   * calls the fan-out runs directly, issue #40).
   */
  dispatchRefusal(
    name: string,
    args: Record<string, unknown>,
    ctx: Pick<ToolContext, "sessionId" | "workingDir">,
  ): Error | null {
    const effective = recoveredShellCall(name, args)?.args ?? args;
    const active = activePolicy();
    const policy = policyCallRefusal(active, name, args, ctx.workingDir) ??
      (effective === args ? null : policyCallRefusal(active, name, effective, ctx.workingDir));
    return policy === null ? this.dispatchGuard?.(name, effective, ctx) ?? null : new Error(policy);
  }

  /**
   * The error result `dispatchGuard` gives `name` with `args`, or `null`
   * when the call may run. For the batch scheduler, before any hook or
   * approval prompt.
   */
  refusalBeforeDispatch(
    name: string,
    args: Record<string, unknown>,
    ctx: Pick<ToolContext, "sessionId" | "workingDir">,
  ): CompressedToolResult | null {
    const refused = this.dispatchRefusal(name, args, ctx);
    if (refused === null || this.canRunResearchOffline(name, args, refused)) return null;
    const code = (refused as { code?: unknown }).code;
    return compressToolResult({
      tool: name,
      status: "error",
      output: refused.message,
      details: { errorName: refused.name, ...(typeof code === "string" ? { code } : {}), refusedBeforeDispatch: true },
    });
  }

  /** Apply the dispatch read observation for work executed outside invoke(), such as Fusion checks. */
  observeDispatch(name: string, args: Record<string, unknown>, ctx: ToolContext): void {
    this.onDispatch?.(name, args, ctx);
  }

  private canRunResearchOffline(name: string, args: Record<string, unknown>, error: Error): boolean {
    // The verification tool rechecks this refusal and withholds the network capability.
    return error instanceof EgressNotAllowedError && error.egressClass === "http" && isNetworkedResearch(name, args);
  }

  async invoke(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<CompressedToolResult> {
    const tool = this.get(name);
    const scope = ctx.documentScope ?? ctx;
    ctx = {
      ...ctx,
      ...(name === "os.fs.read_document" ? {
        documentScope: scope,
        documentMaskVersion: () => hash("sha256", JSON.stringify(this.knownSecrets())),
      } : {}),
      // File pages must mask both catalogs together, before any cut.
      maskToolOutput: text => maskSecrets(text, name === "os.fs.read"
        ? [...knownSecretsFromEnv(), ...this.knownSecrets()] : this.knownSecrets()),
      organizationPolicy: createPolicyEvaluation(activePolicy(), ctx.workingDir),
    };
    // An alias shape the tool reads (`argument-aliases.ts`: `os.fs.move`
    // `{paths, destination}`) is rewritten here, before any wrapper
    // (read scope) sees the call, and the result's last line says how
    // it was read.
    const aliased = readArgumentAliases(name, args, {
      isFile: (path) => isExistingFile(path, ctx.workingDir),
    });
    const masks = !UNMASKED_TOOLS.has(name);
    let result: CompressedToolResult;
    try {
      // Models sometimes emit a JSON value one level over-encoded (a
      // number as "200000", an array as "[\"a.png\"]"). Unwrap those
      // before dispatch; anything that cannot be coerced is passed
      // through untouched so the tool reports its own error.
      const sourceArgs = coerceToolArgs(name, aliased?.args ?? args);
      const shell = recoveredShellCall(name, sourceArgs);
      if (shell) ctx = { ...ctx, recoveredShellCmd: shell.command };
      // Images are checked and loaded through the same real paths. Keep
      // the general filesystem tools' lexical-or-canonical scope contract.
      const vision = name === "vision.describe" ? resolveVisionReadPaths(sourceArgs, ctx.workingDir) : undefined;
      const reply = name === "reply" ? resolveReplyReadPaths(sourceArgs, ctx.workingDir) : undefined;
      const runArgs = vision?.args ?? reply?.args ?? shell?.args ?? sourceArgs;
      if (reply) ctx = { ...ctx, replyReadPaths: reply.original };
      if (vision) ctx = { ...ctx, visionReadFiles: vision.files };
      const policy = ctx.organizationPolicy!.refusal(name, sourceArgs) ??
        (runArgs === sourceArgs ? null : ctx.organizationPolicy!.refusal(name, runArgs));
      if (policy !== null) throw new Error(policy);
      // Read taint first (a read inside a constrained folder narrows the
      // session's policy), then the egress guard against that narrowed
      // policy: the backstop for callers that did not ask
      // `refusalBeforeDispatch`, and the check for a call that both reads
      // and sends.
      this.observeDispatch(name, sourceArgs, ctx);
      if (runArgs !== sourceArgs) this.observeDispatch(name, runArgs, ctx);
      const refused = this.dispatchGuard?.(name, runArgs, ctx) ?? null;
      if (refused !== null && !this.canRunResearchOffline(name, runArgs, refused)) throw refused;
      // Checkpoint hook (ATO-1056) after the guards: a refused call saves
      // nothing. A hook never stops the call.
      if (this.beforeInvoke !== undefined) {
        try {
          await this.beforeInvoke(name, runArgs, ctx);
        } catch {
          // A hook never stops the call.
        }
      }
      result = await tool.run(runArgs, ctx);
    } catch (err) {
      // Same error object (its class matters to callers), one more line.
      // A message that cannot be set (a getter-only DOMException) is left
      // as it is: the error itself must reach the caller unchanged.
      if (aliased !== null && err instanceof Error && !ctx.signal.aborted) {
        try {
          err.message = `${err.message}\n${aliased.note}`;
        } catch {
          // keep `err` as thrown
        }
      }
      throw masks ? maskErrorSecrets(err, this.knownSecrets()) : err;
    }
    if (aliased !== null) result = withAliasNote(result, aliased.note);
    // Secrets are masked first, so the cloud promotion, the spill file
    // and the untrusted framing below all see the marker, never the key.
    if (masks && ctx.modelMode !== "cloud" && isHeadRead(name)) {
      const known = [...knownSecretsFromEnv(), ...this.knownSecrets()];
      result = localReadPreview(maskResultSecrets(result, known), known);
    } else if (masks) result = maskResultSecrets(result, this.knownSecrets());
    // Outside text is framed before it is promoted or spilled (ATO-913):
    // the spill file then holds the framed, marker-neutralised page, not
    // the raw one, and the cloud promotion reads the framed copy too.
    const untrusted =
      tool.untrustedOutput ?? this.spilledUntrustedSource(name, args, ctx);
    if (untrusted !== undefined) result = markUntrustedResult(result, untrusted, tool.untrustedOutputBudget);
    const outside = untrusted ?? tool.externalSource;
    if (outside !== undefined) this.onUntrustedOutput?.(ctx.sessionId, outside);
    // ATO-586: an incognito chat leaves no full-output file in the temp folder.
    return ctx.modelMode === "cloud"
      ? fullToolResult(result)
      : this.outputSpill && ctx.incognito !== true
        ? await this.outputSpill.spill(name, ctx.sessionId, result)
        : result;
  }

  /**
   * The source label of an untrusted tool whose spill file `os.fs.read`
   * is reading (ATO-913), else `undefined`. A saved web page read back
   * in slices is still a web page: any slice past the file's framing
   * line would otherwise reach the model as a trusted file.
   */
  private spilledUntrustedSource(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolContext,
  ): string | undefined {
    if (name !== "os.fs.read") return undefined;
    const stemOf = this.outputSpill?.spilledToolStem;
    if (stemOf === undefined || typeof args.path !== "string") return undefined;
    let stem: string | null;
    try {
      stem = stemOf.call(this.outputSpill, resolveUserPath(args.path, ctx.workingDir));
    } catch {
      return undefined;
    }
    if (stem === null) return undefined;
    for (const tool of this.tools.values()) {
      if (tool.untrustedOutput !== undefined && fileStem(tool.name) === stem) {
        return tool.untrustedOutput;
      }
    }
    return undefined;
  }
}

/** `path` (resolved against `workingDir`) is an existing file; any failure is no. */
function isExistingFile(path: string, workingDir: string): boolean {
  try {
    return statSync(resolveUserPath(path, workingDir)).isFile();
  } catch {
    return false;
  }
}

import { loadOutputSchema, settleStructuredAnswer, type OutputSchema } from "./run-output-schema.js";
import { buildRunToolFilter, unmatchedToolPatterns } from "./run-tool-filter.js";
import { readRunPromptFile, readRunPromptStdin, readRunStdinContext } from "./run-prompt-input.js";
import { validateExportFile, writeExportFile } from "../session/chat-export-file.js";
import { projectDecisionOriginRefusal } from "./project-decision-origin.js";
import { createRunOutputSafety, createRunTokenAccounting } from "./run-output-safety.js";
import { getStateSecretPaths } from "../config/config-file.js";
import { runtimeKnownSecrets } from "../runtime/runtime-known-secrets.js";
import { isSecretEnvName } from "../sandbox/command-env.js";

import { statSync } from "node:fs";
import { resolve } from "node:path";

import {
  formatApprovalCategory,
  formatApprovalLevel,
  formatNeverGrantedNote,
  resolveBootApprovalLevel,
} from "../approval/approval-level.js";
import { getConfig } from "../config/index.js";
import {
  formatLlamaUnreachableHint,
  formatLlamaWrongServerHint,
  llamaWrongServerStatus,
} from "../llm/llama-server-health.js";
import {
  LOCAL_ENGINE_START_HINT,
  LOCAL_SERVER_NOT_FOUND_CODE,
  classifyLocalServerError,
  isLocalEngineDown,
  localServerErrorLines,
  turnBudgetStopLine,
} from "../llm/reliability/index.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import { createAgentRuntime } from "../runtime/bootstrap.js";
import type { AgentRuntime } from "../runtime/bootstrap.js";
import type { AgentLoopEvent } from "../agent/agent-contract.js";
import {
  canGrantCategory,
  describeCategoryGrant,
  describeMcpToolGrant,
  canGrantShape,
  type ApprovalGrantScope,
  type ApprovalRequest,
} from "../approval/approval-gate.js";
import {
  canGrantAlways,
  describeAlwaysRule,
} from "../approval/approval-rules.js";
import { siteGrantHost } from "../approval/site-grants.js";
import type { UserQuestionAnswer } from "../approval/user-question.js";
import {
  cliShowsQuestions,
  formatCliQuestionPrompt,
  promptCliQuestion,
} from "./cli-user-question.js";
import { formatSkillCatalogOmittedNote } from "../skills/index.js";
import { createStderrSink } from "../tracing/structured-logger.js";
import {
  isFailedSessionStatus,
  type SessionState,
} from "../session/session-state.js";
import { findConstraintRefusal, formatConstraintRefusal } from "../runtime/constraint-refusal.js";
import {
  createStdinLineQueue,
  type StdinLineQueue,
} from "./stdin-line-queue.js";
import { armHardExitDeadline } from "./hard-exit-deadline.js";
import { startRunMemoryTrace, type PhaseHook, type RunMemoryTrace } from "./run-memory-trace.js";
import { parseAllowedCommand, pinAllowedCommand, type AllowedCommand } from "./run-allowed-command.js";
import { editProjectStatuses, PROJECT_GATE_EXIT, settleProjectGate } from "./run-project-gate.js";
import { normalizeCriterionId } from "../session/project-criterion-id.js";
import { PROJECT_LIMITS } from "../session/project-limits.js";
import { parsePlanTaskLessons, withProject, type PersonBacklogStatus, type PersonDecisionStatus, type PersonLessonStatus } from "../session/session-project.js";
import {
  emptyHeadlessArgs,
  headlessArgsConflict,
  readHeadlessFlag,
  type RunHeadlessArgs,
} from "./run-headless-args.js";
import { resolveRunModel, type RunModelPin } from "./run-model-pin.js";
import { loadResumeSession } from "./run-resume-session.js";
import {
  createRunJsonCursor,
  runFatalResultEvent,
  runJsonEvent,
  runResultEvent,
  runStartEvent,
  type RunJsonEvent,
} from "./run-json-events.js";

interface RunArgs extends RunHeadlessArgs {
  workingDir: string;
  maxSteps: number | null;
  noApproval: boolean;
  /** ATO-586: an incognito chat, deleted when the run ends. */
  incognito: boolean;
  /** Issue #37: `--director`, the session's fusion director; null lets the runtime pick (and say which). */
  director: string | null;
  /** Issue #71: `--reviewer`, the session's fusion reviewer, or "none". */
  reviewer: string | null;
  /** Issue #37: `--worker`, the session's preferred fusion worker. */
  worker: string | null;
  /** Issue #39: `--session`, continue this stored chat. */
  session: string | null;
  /** Issue #39: `--approve <version>`, approve the session's open project gate first. */
  approve: boolean;
  /** The version `--approve` names; null when bare (the run shows the gate and asks for it). */
  approveVersion: number | null;
  /** An explicit person-initiated edit for the plan gate before reading stdin. */
  decisionStatus?: Readonly<Record<string, PersonDecisionStatus>>;
  backlogStatus?: Readonly<Record<string, PersonBacklogStatus>>;
  lessonStatus?: Readonly<Record<string, PersonLessonStatus>>;
  /** Issue #39: `--auto-approve-project`, approve every project gate as it opens (explicit only). */
  autoApproveProject: boolean;
  /** Issue #95: `--allow-command "<exact command>"` (repeatable), pre-approved in `--cwd` or below. */
  allowCommands: AllowedCommand[];
}

const HELP =
  [
    "atomic-agent run — chat with the agent over stdin",
    "",
    "Usage:",
    "  atomic-agent run [options]           interactive: one message per line",
    '  echo "<goal>" | atomic-agent run     one-shot: answer on stdout, logs on stderr',
    "                                       (each piped line is a separate turn)",
    '  atomic-agent run [options] "<goal>"  one turn; stdin only answers approvals',
    "",
    "Options:",
    "  --force             Allow -o / --output-last-message to replace an existing file",
    "                       Output is relative to --cwd and written only after success with a reply",
    "  --allowed-tools <list> / --disallowed-tools <list>  Restrict tools; grants no approval",
    "  --prompt-file <path|->  Read one UTF-8 prompt, at most 4 MiB, from a regular file or stdin",
    "                       File paths are relative to --cwd; non-regular files are refused",
    "                       With -, stdin cannot answer approvals; unavailable requests are denied",
    "                       Prompt arguments are visible in ps and /proc/<pid>/cmdline; prefer a file",
    "  --cwd <dir>          Working directory for OS tools (default: current directory)",
    "  --working-dir <dir>  Alias for --cwd",
    "  --max-steps <n>      Hard step ceiling for one task (default: agent.task.maxSteps)",
    "  --no-approval        Force approval level 5: auto-approve every dangerous tool call",
    "  --output-schema <file|json>  Validate final JSON; mismatch exits 3 without publishing -o",
    "                       Schema files are regular files inside --cwd; no automatic repair call",
    "  --stdin-context      Append up to 64 KiB of UTF-8 stdin to the prompt; consumes approval input",
    "  --ephemeral          Private run: no memory/history; same lifecycle as --incognito",
    "  --incognito          Incognito chat: nothing is saved to memory, the chat is deleted when the run ends",
    "  --director <member>  Fusion director for this chat, one of llm.runMode.fusion.team.directors",
    "                       (\"<providerId>:<model>\"); default: the only one available, else the team's default",
    "  --worker <member>    Preferred fusion worker for this chat, one of the team's workers",
    "  --reviewer <member>  Fusion reviewer for this chat, one of the team's reviewers, \"none\" for no review, or \"team\" to let the team pick",
    "  --session <id>       Continue this stored chat",
    "  --approve <version>  Approve the chat's open fusion project gate (brief, plan or milestone)",
    "                       at the version printed with it, then continue; needs --session",
    "  --defer-decision <id>[,<id>]       Defer decisions from the approved brief",
    "  --reactivate-decision <id>[,<id>] Restore decisions to active status",
    "                       Needs --session at the plan gate. Prints the new plan version",
    "                       and exits 3 for separate approval. Cannot be combined with",
    "                       --approve or --auto-approve-project.",
    "  --defer-lesson <id>[,<id>]       Defer binding lessons for this plan",
    "  --activate-lesson <id>[,<id>]    Require binding lessons again",
    "                       Needs --session at the plan gate. Prints the new plan version",
    "                       and exits 3 for separate approval. Cannot be combined with",
    "                       --approve or --auto-approve-project.",
    "  --defer-backlog <id>[,<id>]       Make promoted backlog items optional in the plan",
    "  --activate-backlog <id>[,<id>]    Require coverage of promoted backlog items again",
    "                       Needs --session at the plan gate. Edit first, then approve",
    "                       the printed version in a separate command. Exit 3 after an edit.",
    "                       Cannot be combined with --approve or --auto-approve-project.",
    "  --auto-approve-project",
    "                       Approve every fusion project gate at its current version as it opens,",
    "                       printing each with its version (scripts only); a failed milestone",
    "                       stops the run (exit 3) for a person",
    '  --allow-command "<command>"',
    "                       Run exactly this one command (e.g. the project's test command) without",
    "                       asking, as a direct exec with these exact words in --cwd or below;",
    "                       repeatable. Any other command, or the same line through a shell, still",
    "                       asks; never implied by --auto-approve-project. It also answers a saved",
    "                       \"ask\" rule for that command. A test runner (node --test, npm test)",
    "                       runs whatever test files it finds, so allowing one allows any code the",
    "                       model can write into --cwd",
    "  --output-format <f>  text (default) | json (one result object) | stream-json (JSONL events)",
    "  --json               Alias for --output-format stream-json",
    "  -m, --model <m>      Model for every turn: <model> on the active provider, <provider> or <provider>:<model>",
    "  --resume <id>        Continue a saved chat (an id or a unique id prefix)",
    "  -c, --continue       Continue the newest saved chat in this folder",
    "  -o, --output-last-message <file>  Write the last reply to this file",
    "",
    "In-session:  /quit exits · /abort cancels the current turn",
    "Exit codes:  0 replied · 1 failed · 2 usage error · 3 waiting at a project gate (session id printed)",
  ].join("\n") + "\n";

export function parseRunArgs(
  args: string[],
): RunArgs | { error: string } | { help: true } {
  let workingDir: string | null = null;
  let maxSteps: number | null = null;
  let noApproval = false;
  let incognito = false;
  let director: string | null = null;
  let worker: string | null = null;
  let reviewer: string | null = null;
  let session: string | null = null;
  let approve = false;
  let approveVersion: number | null = null;
  let autoApproveProject = false;
  const decisionStatus = new Map<string, PersonDecisionStatus>();
  const backlogStatus = new Map<string, PersonBacklogStatus>();
  const lessonStatus = new Map<string, PersonLessonStatus>();
  const allowCommands: AllowedCommand[] = [];
  const headless = emptyHeadlessArgs();
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    switch (flag) {
      case "--help":
      case "-h":
        return { help: true };
      case "--cwd":
      case "--working-dir": {
        const value = args[++i];
        if (!value) return { error: `${flag} requires a value` };
        const resolved = resolve(value);
        // A typo'd path used to sail through: the run booted, printed the
        // bogus directory in its banner as though healthy, ENOENT'd on
        // every filesystem tool until the step budget ran out — and then
        // exited 0. Catch it before anything boots.
        let isDirectory = false;
        try {
          isDirectory = statSync(resolved).isDirectory();
        } catch {
          isDirectory = false;
        }
        if (!isDirectory) {
          return { error: `${flag} is not a directory: ${resolved}` };
        }
        workingDir = resolved;
        break;
      }
      case "--max-steps": {
        const value = args[++i];
        const parsed = value ? Number.parseInt(value, 10) : NaN;
        if (!Number.isFinite(parsed))
          return { error: "--max-steps expects an integer" };
        maxSteps = parsed;
        break;
      }
      case "--no-approval":
        noApproval = true;
        break;
      case "--incognito":
        incognito = true;
        break;
      case "--session": {
        const value = args[++i];
        if (!value) return { error: "--session requires a value" };
        session = value;
        break;
      }
      case "--approve": {
        approve = true;
        const value = args[i + 1];
        if (value !== undefined && /^\d+$/.test(value)) {
          approveVersion = Number(value);
          i += 1;
        }
        break;
      }
      case "--auto-approve-project":
        autoApproveProject = true;
        break;
      case "--defer-decision":
      case "--reactivate-decision": {
        const value = args[++i];
        if (value === undefined || value.startsWith("--")) return { error: `${flag} expects a comma-separated list of decision ids` };
        const status = flag === "--defer-decision" ? "deferred" : "active";
        for (const raw of value.split(",")) {
          const id = normalizeCriterionId(raw);
          if (id === null) return { error: `${flag} expects valid decision ids` };
          if (decisionStatus.has(id) && decisionStatus.get(id) !== status) {
            return { error: `cannot defer and reactivate decision ${id} in one command` };
          }
          decisionStatus.set(id, status);
          if (decisionStatus.size > PROJECT_LIMITS.decisions) {
            return { error: `at most ${PROJECT_LIMITS.decisions} decision ids may be edited` };
          }
        }
        break;
      }
      case "--defer-lesson":
      case "--activate-lesson": {
        const values = args[++i]?.split(",").map((id) => id.trim());
        const seen = new Set<string>();
        for (const id of values ?? []) {
          if (seen.has(id)) return { error: `${flag}: duplicate lesson id ${id}` };
          seen.add(id);
        }
        const ids = parsePlanTaskLessons(values);
        if (ids === null) return { error: `${flag} expects a comma-separated list of lesson ids` };
        const status = flag === "--defer-lesson" ? "deferred" : "active";
        for (const id of ids) {
          if (lessonStatus.has(id) && lessonStatus.get(id) !== status) {
            return { error: `cannot defer and activate lesson ${id} in one command` };
          }
          lessonStatus.set(id, status);
        }
        if (lessonStatus.size > PROJECT_LIMITS.lessonFiles) return { error: `at most ${PROJECT_LIMITS.lessonFiles} lesson ids may be edited` };
        break;
      }
      case "--defer-backlog":
      case "--activate-backlog": {
        const value = args[++i];
        if (value === undefined || value.startsWith("--")) return { error: `${flag} expects a comma-separated list of backlog ids` };
        const status = flag === "--defer-backlog" ? "deferred" : "active";
        for (const raw of value.split(",")) {
          const id = raw.trim();
          if (!id || id.length > PROJECT_LIMITS.id || /\s/.test(id)) return { error: `${flag} expects valid backlog ids` };
          const previous = backlogStatus.get(id);
          if (previous !== undefined && previous !== status) {
            return { error: `cannot defer and activate backlog item ${id} in one command` };
          }
          backlogStatus.set(id, status);
          if (backlogStatus.size > PROJECT_LIMITS.backlog) {
            return { error: `at most ${PROJECT_LIMITS.backlog} backlog ids may be edited` };
          }
        }
        break;
      }
      case "--allow-command": {
        const value = args[++i];
        if (value === undefined) return { error: "--allow-command requires a command" };
        const command = parseAllowedCommand(value);
        if ("error" in command) return { error: command.error };
        allowCommands.push(command);
        break;
      }
      case "--reviewer": {
        const value = args[++i];
        if (!value) return { error: `${flag} requires a value` };
        const colon = value.indexOf(":");
        if (value !== "none" && value !== "team" && (colon <= 0 || colon === value.length - 1)) {
          return { error: `${flag} expects "<providerId>:<model>", "none" or "team"` };
        }
        reviewer = value;
        break;
      }
      case "--director":
      case "--worker": {
        const value = args[++i];
        if (!value) return { error: `${flag} requires a value` };
        const colon = value.indexOf(":");
        if (colon <= 0 || colon === value.length - 1) return { error: `${flag} expects "<providerId>:<model>"` };
        if (flag === "--director") director = value;
        else worker = value;
        break;
      }
      default: {
        const read = readHeadlessFlag(args, i, headless);
        if (read === null) return { error: `unknown flag: ${flag}` };
        if (typeof read === "object") return read;
        i = read;
      }
    }
  }

  if (approve || autoApproveProject || decisionStatus.size > 0 || backlogStatus.size > 0 || lessonStatus.size > 0) {
    const refusal = projectDecisionOriginRefusal();
    if (refusal !== undefined) return { error: refusal };
  }
  if (decisionStatus.size > 0) {
    if (session === null) return { error: "decision status edits need --session <id>" };
    if (approve) return { error: "decision status edits cannot be combined with --approve" };
    if (autoApproveProject) return { error: "decision status edits cannot be combined with --auto-approve-project" };
  }
  if (backlogStatus.size > 0) {
    if (session === null) return { error: "backlog status edits need --session <id>" };
    if (approve) return { error: "backlog status edits cannot be combined with --approve" };
    if (autoApproveProject) return { error: "backlog status edits cannot be combined with --auto-approve-project" };
  }
  if (lessonStatus.size > 0) {
    if (session === null) return { error: "lesson status edits need --session <id>" };
    if (approve) return { error: "lesson status edits cannot be combined with --approve" };
    if (autoApproveProject) return { error: "lesson status edits cannot be combined with --auto-approve-project" };
  }
  if (approve && session === null) return { error: "--approve needs --session <id>" };
  if (headless.ephemeral) incognito = true;
  if (session !== null && incognito) return { error: `--session and ${headless.ephemeral ? "--ephemeral" : "--incognito"} cannot be combined` };
  const conflict = headlessArgsConflict(headless, incognito);
  if (conflict !== null) return { error: conflict };
  if (session !== null && headless.resume !== null) return { error: "--session cannot be combined with --resume or --continue" };
  return {
    workingDir: workingDir ?? process.cwd(),
    maxSteps,
    noApproval,
    incognito,
    director,
    worker,
    reviewer,
    session,
    approve,
    approveVersion,
    ...(decisionStatus.size === 0 ? {} : { decisionStatus: Object.fromEntries(decisionStatus) }),
    ...(backlogStatus.size === 0 ? {} : { backlogStatus: Object.fromEntries(backlogStatus) }),
    ...(lessonStatus.size === 0 ? {} : { lessonStatus: Object.fromEntries(lessonStatus) }),
    autoApproveProject,
    allowCommands,
    ...headless,
  };
}

interface CliApprovalAnswer {
  approved: boolean;
  /**
   * Issue #95: nobody could be asked (stdin ended, or a non-interactive
   * stdin's next line was a message, not an answer). Resolved as an
   * `automatic` denial, so the model is never told the user declined.
   */
  unavailable?: true;
  grant?: ApprovalGrantScope;
  /** The answer to an `ask_user` question (`cli-user-question.ts`). */
  answer?: UserQuestionAnswer;
}

/**
 * The text `promptApproval` writes before reading the answer: what is
 * asked, the grant options this request allows, and — when the category
 * can never be granted for the session — a note naming that category.
 */
export function formatCliApprovalPrompt(request: ApprovalRequest): string {
  if (request.question) return formatCliQuestionPrompt(request.question);
  const grantCategory = canGrantCategory(request);
  const grantShape = canGrantShape(request);
  const lines = [
    "",
    `» approval required for tool: ${request.tool}`,
    `  kind: ${formatApprovalCategory(request.category)}`,
    `  reason: ${request.reason}`,
  ];
  if (request.preview) lines.push(`  preview: ${request.preview}`);
  if (request.affectedResources?.length) {
    lines.push(`  affects: ${request.affectedResources.join(", ")}`);
  }
  const options = ["y = approve once"];
  if (grantCategory) {
    options.push(
      siteGrantHost(request) !== null
        ? `s = allow ${describeCategoryGrant(request)} this session`
        : describeMcpToolGrant(request) !== null
          ? `s = allow ${describeMcpToolGrant(request)} this session`
        : request.grantKey !== undefined
          ? `s = allow this kind to ${request.grantKey} this session`
        : "s = allow this kind this session",
    );
  }
  if (grantShape) {
    options.push(`a = allow all ${request.commandShape} this session`);
  }
  // Saved, unlike the two above (ATO-1142).
  if (canGrantAlways(request)) {
    options.push(`w = ${describeAlwaysRule(request)}`);
  }
  options.push("N = deny");
  if (!grantCategory) {
    lines.push(`  (${formatNeverGrantedNote(request.category)})`);
  }
  lines.push(`  approve? [${options.join(", ")}] `);
  return lines.join("\n");
}

/**
 * Whether a stdin line answers an approval prompt: one of the offered
 * keys (`y`, `s`, `a`, `w`, `n`), `yes` / `no`, or an empty line (Enter,
 * the default `N`), in any case. Anything else is a message for the
 * agent, not an answer.
 */
export function isApprovalAnswer(line: string): boolean {
  return /^(y|yes|n|no|s|a|w|)$/.test(line.trim().toLowerCase());
}

/**
 * Interactive approval over stdin. We ask the operator to confirm each
 * dangerous action; `y`/`yes` approves this call, `s` also grants the
 * category for the session, `a` grants this shell command shape, `w`
 * saves an "always allow" rule for this project (`canGrantAlways`).
 * Any other answer (`n`, `no`, Enter, a grant key this request does not
 * offer) is a refusal. The grant options mirror the TUI prompt;
 * they are offered here too because a CLI operator has the same physical
 * access to the machine. A category that is never grantable
 * (`isGrantableCategory`: trust config, e-mail, fusion fan-out) only
 * ever shows `y/N`.
 *
 * The answer is the next line of the same stdin queue the chat loop
 * reads (ATO-802), so a piped "y" written together with the next
 * message answers this prompt and the message stays queued for the
 * next turn. Only a line shaped like an answer (`isApprovalAnswer`) is
 * taken: any other line stays queued as the next message, so a driver
 * that pipes "task\ncontinue" without answering loses nothing to the
 * prompt. EOF before an answer, or (when stdin is not a terminal) a
 * line that is not an answer, means nobody could be asked: the call is
 * refused as `unavailable`, never as the user's decision (issue #95). A
 * non-answer typed at a terminal stays a refusal, as before.
 */
async function promptApproval(
  request: ApprovalRequest,
  lines: StdinLineQueue,
  interactive: boolean,
): Promise<CliApprovalAnswer> {
  const grantCategory = canGrantCategory(request);
  const grantShape = canGrantShape(request);
  process.stderr.write(formatCliApprovalPrompt(request));
  if (request.question) {
    return promptCliQuestion(request.question, lines, (text) => process.stderr.write(text));
  }
  const head = await lines.peek();
  if (head === null) {
    process.stderr.write(`\n  ${APPROVAL_UNAVAILABLE}: stdin ended before an answer; not run\n`);
    return { approved: false, unavailable: true };
  }
  if (!isApprovalAnswer(head)) {
    if (!interactive) {
      process.stderr.write(
        `\n  ${APPROVAL_UNAVAILABLE}: the next input line is not an answer, kept as the next message; not run\n`,
      );
      return { approved: false, unavailable: true };
    }
    process.stderr.write(
      "\n  denied: the next input line is not an answer, kept as the next message\n",
    );
    return { approved: false };
  }
  await lines.next();
  const answer = head.trim().toLowerCase();
  if (answer === "s" && grantCategory) {
    process.stderr.write(
      `\n  granted: ${formatApprovalCategory(request.category)} for this session\n`,
    );
    return { approved: true, grant: "category" };
  }
  if (answer === "a" && grantShape) {
    process.stderr.write(
      `\n  granted: ${request.commandShape} commands for this session\n`,
    );
    return { approved: true, grant: "shape" };
  }
  if (answer === "w" && canGrantAlways(request)) {
    process.stderr.write(
      `\n  saved: ${describeAlwaysRule(request)} (approval-rules.json in the agent's state folder)\n`,
    );
    return { approved: true, grant: "always" };
  }
  return { approved: /^(y|yes)$/.test(answer) };
}

/** Issue #95: what an approval nobody could be asked is called, on stderr and to the model. */
export const APPROVAL_UNAVAILABLE = "approval unavailable (non-interactive run)";

/** The denial reason the model reads for an unavailable approval: nobody declined. */
const APPROVAL_UNAVAILABLE_REASON =
  `${APPROVAL_UNAVAILABLE}: no answer could be read from stdin, so nobody was asked and nobody declined it. ` +
  "Report it as not run for that reason, not as refused by the user";

/**
 * The unavailable reason, plus (issue #95) the commands `--allow-command`
 * pre-approves, so the model can retry in exactly that form.
 */
function unavailableReason(allowed: readonly AllowedCommand[], argv: readonly string[] | undefined, notPinned: string | null): string {
  if (allowed.length === 0) return APPROVAL_UNAVAILABLE_REASON;
  if (notPinned !== null) {
    return `${APPROVAL_UNAVAILABLE_REASON}. It is the allowed command \`${(argv ?? []).join(" ")}\`, but ${notPinned}, so it cannot run unattended`;
  }
  const listed = allowed.map((command) => `\`${command.argv.join(" ")}\``).join(", ");
  return `${APPROVAL_UNAVAILABLE_REASON}. This run pre-approves only ${listed}, run as exactly those words in its folder`;
}

/** Transport failures that mean "nothing answered at the configured URL". */
const TRANSPORT_NO_ANSWER =
  /fetch failed|ECONNREFUSED|ECONNRESET|socket hang up|timeout/i;

/** What `formatAgentEvent` needs to decorate a local-route failure. */
export interface LlamaHintContext {
  /** `formatLlamaUnreachableHint(url)`, or null off the local route. */
  llamaHint?: string | null;
  /**
   * `localModels.url`, set together with `llamaHint`: names the address
   * in the wrong-server line when llama-server answered 404/405.
   */
  llamaUrl?: string | null;
  hintShown?: { value: boolean };
  /** A local model is configured: a constraint refusal offers switching to it. */
  localModelConfigured?: boolean;
}

/**
 * The hint for this failure, or null. A llama-server that answered
 * 404/405 is running, so it gets "wrong server or no model loaded"
 * rather than "start it" (ATO-870); a transport error where nothing
 * answered keeps the unreachable hint.
 */
function pickLlamaHint(
  category: string,
  message: string,
  ctx: LlamaHintContext,
): string | null {
  if (category !== "transport" || !ctx.llamaHint) return null;
  const status = llamaWrongServerStatus(message);
  if (status !== null) {
    return ctx.llamaUrl ? formatLlamaWrongServerHint(ctx.llamaUrl, status) : null;
  }
  return TRANSPORT_NO_ANSWER.test(message) ? ctx.llamaHint : null;
}

function withLlamaHint(
  base: string,
  category: string,
  message: string,
  ctx?: LlamaHintContext,
): string {
  if (!ctx || ctx.hintShown?.value) return base;
  const hint = pickLlamaHint(category, message, ctx);
  if (hint === null) return base;
  if (ctx.hintShown) ctx.hintShown.value = true;
  const indented = hint
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
  return `${base}\n${indented}`;
}

/**
 * Render one agent-loop event as a diagnostic stderr line, or null for
 * events other surfaces own. Exported for tests.
 *
 * `ctx.llamaHint` carries the actionable llama-server message when the
 * active text route is the local server: a transport failure there is
 * almost always "llama-server is not running", and the raw undici string
 * ("fetch failed") tells the operator none of URL / cause / fix. The hint
 * is appended once per process — every retry repeating three lines of
 * advice would bury the log.
 */
export function formatAgentEvent(
  event: AgentLoopEvent,
  ctx?: LlamaHintContext,
): string | null {
  switch (event.type) {
    case "budget_notice":
    case "fusion_director_notice":
      return `» ${event.text}`;
    case "user_message":
      return null;
    case "turn_started":
      return `» turn ${event.turnIndex} started`;
    case "turn_finished":
      // Issue #29: say why a turn its fusion USD cap stopped ended there.
      if (event.reason === "budget" && event.budget !== undefined) {
        return `» ${turnBudgetStopLine(event.budget.spentUsd, event.budget.capUsd)} (turn ${event.turnIndex}, ${event.stepCount} steps, ${event.durationMs}ms)`;
      }
      return `» turn ${event.turnIndex} ${event.reason} (${event.stepCount} steps, ${event.durationMs}ms)`;
    case "step_started":
      return `[step ${event.stepIndex}] started`;
    case "step_finished":
      return `[step ${event.stepIndex}] ${event.summary} (${event.durationMs}ms)`;
    case "llm_event": {
      const inner = event.event;
      if (inner.type === "tool_call_parsed") {
        return `  → ${inner.call.tool}(${JSON.stringify(inner.call.args)})`;
      }
      if (inner.type === "tool_call_executed") {
        return `  ← ${inner.result.tool} ${inner.result.status}: ${inner.result.summary}${inner.result.truncated ? " (truncated)" : ""}`;
      }
      if (inner.type === "step_error") {
        const base = `  ! [${inner.category}] ${inner.error.message}`;
        return withLlamaHint(base, inner.category, inner.error.message, ctx);
      }
      // assistant_reply / reasoning are emitted to stdout from the chat loop instead.
      return null;
    }
    case "loop_completed":
      return null;
    case "loop_failed": {
      // A per-folder constraint refused the turn: the same sentence and
      // hint as the TUI and the stable code, never a provider failure.
      const constraint = findConstraintRefusal(event.error);
      if (constraint !== null) {
        const text = formatConstraintRefusal(constraint, { localModelConfigured: ctx?.localModelConfigured ?? false });
        return `» turn stopped [${constraint.code}]: ${text.split("\n").join("\n  ")}`;
      }
      const base = `» loop failed [${event.category}]: ${event.error.message}`;
      // ATO-772: the managed local model's process is gone; the turn ended
      // without waiting, and the fix is one command.
      if (isLocalEngineDown(event.error)) return `${base}\n    ${LOCAL_ENGINE_START_HINT}`;
      // ATO-707 / ATO-737: a local server's typed 400 in plain words. A
      // 404/405 keeps the wrong-server hint, which names `models check`.
      const local = classifyLocalServerError(event.error);
      if (local !== null && local.code !== LOCAL_SERVER_NOT_FOUND_CODE) {
        // An OpenAI-compatible server's message already says it
        // (`humanizeOpenAiHttpError`); saying it twice helps nobody.
        if (event.error.message.includes(local.message)) return base;
        return [base, ...localServerErrorLines(local).map((line) => `    ${line}`)].join("\n");
      }
      return withLlamaHint(base, event.category, event.error.message, ctx);
    }
    default:
      return null;
  }
}

/**
 * The `skills:` row of the startup banner. `installed` has always been
 * `runtime.skillCatalog.length`, which is the catalog the prompt got,
 * not the number of skills on disk — so on an install big enough to
 * overflow `skills.catalogTokenBudget` the banner quietly understated
 * itself and the operator had no hint that anything was missing
 * (issue #466, whose fix stopped at the prompt).
 *
 * Nothing dropped renders byte-identically to the pre-fix banner: the
 * suffix is the whole change, and it is absent at zero.
 */
export function formatSkillsBannerValue(
  installed: number,
  dropped: number,
): string {
  const base = `${installed} installed`;
  return dropped > 0
    ? `${base}, ${formatSkillCatalogOmittedNote(dropped)}`
    : base;
}

interface ChatLoopOptions {
  runtime: AgentRuntime;
  initialSession: SessionState;
  /**
   * `--max-steps`, when given: a hard ceiling for each task. Absent, no
   * `maxSteps` is passed and the runtime runs legs of `agent.maxSteps`
   * up to the `agent.task.maxSteps` ceiling.
   */
  maxSteps?: number;
  /**
   * `--director` / `--worker` (issue #37): sent with the first turn, which
   * stamps them on the session; later turns keep the stamp.
   */
  team?: { director?: string; worker?: string; reviewer?: string };
  controller: AbortController;
  /** Stdin lines, shared with the approval prompt. */
  lines: StdinLineQueue;
  /** Whether turns are offered `ask_user` (`cliShowsQuestions`). */
  questions: boolean;
  /** The prompt argument (ATO-2307): one turn; stdin is reserved for approvals unless context was explicitly requested. */
  prompt?: string;
  publicResume?: boolean;
  /** Restriction only; ordinary policy, approval and worker ceilings still apply. */
  toolFilter?: (name: string) => boolean;
  /** `--model`: the provider (and model) every turn is pinned to. */
  modelPin?: RunModelPin;
  /** Sees every event of each turn (the JSON stream). */
  eventHook?: (event: AgentLoopEvent) => void;
  /** Gets each turn's closing reply, null when the turn ended without one. */
  onReply?: (reply: string | null) => void;
  onUsage?: (usage: { promptTokens: number; completionTokens: number } | undefined) => void;
  /** False in the JSON formats: stdout carries JSON only, not the reply lines. */
  textOutput: boolean;
  /**
   * Stdin is piped, not a terminal. A piped multi-line prompt still runs
   * one turn per line, so the first time a second line becomes its own
   * turn a one-line notice goes to stderr (ATO-910).
   */
  piped: boolean;
  /**
   * Fusion project gates (issue #39): `approveFirst` approves the
   * session's open gate before reading stdin (`--approve`); `auto`
   * approves every gate as it opens (`--auto-approve-project`).
   * Otherwise the loop stops at a gate and the run exits 3.
   */
  projectGate?: { approveFirst: boolean; approveVersion?: number | null; auto: boolean };
  /** The opt-in memory trace (issue #106): each turn, gate check and stdin read is a phase. */
  trace: RunMemoryTrace | null;
}

/** `fn` as the trace's phase `name`, or just `fn` with no trace. */
function inPhase<T>(trace: RunMemoryTrace | null, name: string, fn: () => T, extra?: Readonly<Record<string, number>>): T {
  return trace === null ? fn() : trace.span(name, fn, extra);
}

interface ChatLoopResult {
  session: SessionState;
  /** Why the loop stopped early at a project gate, when it did. */
  projectGate?: "waiting" | "refused";
}

/**
 * The stderr notice for piped stdin whose second line became a separate
 * turn: a multi-line prompt is not read as one message.
 */
export const STDIN_LINE_PER_TURN_NOTICE =
  "stdin: each line is sent as a separate turn; join a multi-line prompt into one line to send it as one message";

/**
 * Read messages line-by-line from stdin and feed them through
 * `runtime.runTurn`. Assistant replies go to stdout (so a pipe captures
 * just the human-readable text); everything else stays on stderr. The
 * loop ends on EOF, `/quit`, or abort.
 */
async function runChatLoop(opts: ChatLoopOptions): Promise<ChatLoopResult> {
  let session = opts.initialSession;

  const collectReply = (): {
    onEvent: (e: AgentLoopEvent) => void;
    getReply: () => string | null;
  } => {
    let reply: string | null = null;
    return {
      onEvent: (event) => {
        // One stdout line per turn: the reply that ended it, never a
        // progress note the model batched with work along the way.
        if (
          event.type === "llm_event" &&
          event.event.type === "assistant_reply" &&
          event.event.progressNote !== true
        ) {
          reply = event.event.text;
        }
      },
      getReply: () => reply,
    };
  };

  let team = opts.team;
  let turnsDriven = 0;
  const driveTurn = (message: string, userMessageOrigin?: "runtime"): Promise<void> => {
    turnsDriven += 1;
    return inPhase(opts.trace, "turn", () => driveTurnUntraced(message, userMessageOrigin), { n: turnsDriven });
  };
  const driveTurnUntraced = async (message: string, userMessageOrigin?: "runtime"): Promise<void> => {
    const collector = collectReply();
    const firstTeam = team;
    team = undefined;
    const claimState = opts.publicResume ? opts.runtime.sessionStore.loadHeadlessResume(session.id) : null;
    if (opts.publicResume) {
      if (claimState === null) throw new Error("chat unavailable");
      if (opts.runtime.turnController.isBusy(session.id)) throw new Error("the chat is already in use");
      const claim = opts.runtime.sessionStore.claimHeadlessResume(session.id);
      if (claim !== "claimed") throw new Error(claim === "busy" ? "the chat is already in use" : "chat unavailable");
    }
    let result: Awaited<ReturnType<AgentRuntime["runTurn"]>>;
    try {
      result = await opts.runtime.runTurn(session, message, {
      ...(opts.maxSteps === undefined ? {} : { maxSteps: opts.maxSteps }),
      ...firstTeam,
      signal: opts.controller.signal,
      origin: "cli",
      ...(userMessageOrigin ? { userMessageOrigin } : {}),
      ...(opts.publicResume ? { requirePublicSession: true } : {}),
      questions: opts.questions,
      ...(opts.modelPin ?? {}),
      ...(opts.toolFilter === undefined ? {} : { toolFilter: opts.toolFilter }),
      eventHook: (event) => {
        collector.onEvent(event);
        opts.eventHook?.(event);
      },
      });
    } finally {
      if (claimState !== null) opts.runtime.sessionStore.releaseTurn(session.id, claimState);
    }
    opts.onUsage?.(result.usage);
    session = result.session;
    const reply = collector.getReply();
    opts.onReply?.(reply);
    if (!opts.textOutput) return;
    if (reply !== null) {
      // Collapse embedded newlines into spaces so the "exactly one
      // stdout line per turn" invariant holds even when the model
      // emits markdown bullet lists or other multi-line content. A
      // line-synchronised driver (`eval-memory/harness/multi-turn-driver.ts`)
      // splits stdout on `\n` and feeds extra lines into its backlog,
      // which on the next prompt resolve *immediately* as fake replies
      // and slide the prompt↔reply pairing by one slot per embedded
      // newline. Reply text destined for analysis lives in the trace
      // file (`tool_invocation.args.text`); stdout is purely a sync
      // channel, so flattening newlines does not lose data.
      const singleLine = reply.replace(/\r?\n/g, " ");
      process.stdout.write(`${singleLine}\n`);
    } else {
      // No assistant_reply was emitted this turn (failed / cancelled /
      // max_steps with no reply). Still write a single newline so the
      // "exactly one stdout line per turn" invariant holds for any
      // line-synchronised driver — the diagnostic detail already went
      // to stderr via formatAgentEvent.
      process.stdout.write("\n");
    }
  };

  const gate = opts.projectGate ?? { approveFirst: false, auto: false };
  let stoppedAt: ChatLoopResult["projectGate"];
  let lastApprovedGate: string | null = null;
  let autoApprovals = 0;
  /**
   * After a turn (or at the start with `--approve`): approve and
   * continue while gates open, or stop at one. False ends the loop.
   */
  const settleGates = (first: "stop" | "approve" | { version: number }): Promise<boolean> =>
    inPhase(opts.trace, "settle-gates", () => settleGatesUntraced(first));
  const settleGatesUntraced = async (first: "stop" | "approve" | { version: number }): Promise<boolean> => {
    let mode = first;
    for (;;) {
      if (opts.controller.signal.aborted) return false;
      // Issue #106: auto-approval must make progress. The same gate at the
      // same version open again right after its approval (a turn that
      // could not move the project), or more approvals than any plan
      // needs, stops here for a person instead of looping forever.
      if (mode === "approve") {
        const view = opts.runtime.projectState?.(session.id) ?? null;
        const key = view === null || view.gate.kind === "none" ? null : `${view.gate.kind}:${"id" in view.gate ? view.gate.id : ""}:${view.version ?? ""}`;
        const why = key !== null && key === lastApprovedGate
          ? "the same gate is open again at the same version right after its approval"
          : key !== null && autoApprovals >= MAX_AUTO_APPROVALS_PER_RUN
            ? `this run already approved ${MAX_AUTO_APPROVALS_PER_RUN} gates`
            : null;
        if (why !== null) {
          const shown = await settleProjectGate(opts.runtime, session.id, "stop");
          process.stderr.write(`project: auto-approval made no progress (${why}); a person decides what next.\n${shown.kind === "stop" ? shown.text : ""}\n`);
          stoppedAt = "waiting";
          return false;
        }
        if (key !== null) {
          lastApprovedGate = key;
          autoApprovals += 1;
        }
      }
      const step = await settleProjectGate(opts.runtime, session.id, mode);
      if (step.kind === "open") return true;
      if (step.kind === "stop") {
        process.stderr.write(`${step.text}\n`);
        stoppedAt = "waiting";
        return false;
      }
      if (step.kind === "failed") {
        process.stderr.write(`${step.text}\n`);
        stoppedAt = "refused";
        return false;
      }
      process.stderr.write(`project: ${step.line}\n`);
      session = withProject(session, step.project);
      if (step.message === null) return true;
      await driveTurn(step.message, "runtime");
      mode = gate.auto ? "approve" : "stop";
    }
  };

  let turnsStarted = 0;
  try {
    if (gate.approveFirst) {
      const view = opts.runtime.projectState?.(session.id) ?? null;
      if (view === null || view.gate.kind === "none") {
        process.stderr.write(`project: nothing waits for approval on session ${session.id}\n`);
        stoppedAt = "refused";
        return { session, projectGate: stoppedAt };
      }
      const version = gate.approveVersion ?? null;
      if (version === null) {
        // Approve only what the person read: show the gate and its version.
        const shown = await settleProjectGate(opts.runtime, session.id, "stop");
        if (shown.kind === "stop") process.stderr.write(`${shown.text}\nRepeat with the version to approve it.\n`);
        stoppedAt = "waiting";
        return { session, projectGate: stoppedAt };
      }
      if (!(await settleGates({ version }))) return { session, ...(stoppedAt ? { projectGate: stoppedAt } : {}) };
    }
    if (opts.prompt !== undefined) {
      await driveTurn(opts.prompt);
      await settleGates(gate.auto ? "approve" : "stop");
      return { session, ...(stoppedAt ? { projectGate: stoppedAt } : {}) };
    }
    while (true) {
      if (opts.controller.signal.aborted) break;
      // Issue #100: the run ends here (the chat finished, or stdin ended).
      // A gate still waiting on the person (a continued chat left at one,
      // say) is said with how to resume and ends the run with its exit
      // code, not a silent 0; auto-approve still takes what it may.
      if (session.status === "completed") {
        await settleGates(gate.auto ? "approve" : "stop");
        break;
      }
      const line = await inPhase(opts.trace, "stdin-read", () => opts.lines.next("you> "));
      if (line === null) {
        await settleGates(gate.auto ? "approve" : "stop");
        break;
      }
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      if (trimmed === "/quit" || trimmed === "/exit") break;
      if (trimmed === "/abort") {
        opts.controller.abort();
        break;
      }
      turnsStarted += 1;
      if (opts.piped && turnsStarted === 2) {
        process.stderr.write(`${STDIN_LINE_PER_TURN_NOTICE}\n`);
      }
      await driveTurn(trimmed);
      if (!(await settleGates(gate.auto ? "approve" : "stop"))) break;
    }
  } finally {
    opts.lines.close();
  }
  return { session, ...(stoppedAt ? { projectGate: stoppedAt } : {}) };
}

export interface RunAgentCommandOptions {
  /** The memory trace to use instead of the one `ATOMIC_AGENT_RUN_MEMORY_TRACE` names (null: none). */
  memoryTrace?: RunMemoryTrace | null;
}

/** More `--auto-approve-project` approvals than any plan's brief, plan and milestones need: past it, a person decides (issue #106). */
export const MAX_AUTO_APPROVALS_PER_RUN = 50;

/**
 * CLI entry for `atomic-agent run`. Pure interactive chat: each stdin
 * line is one user message, each `reply` from the model becomes one
 * assistant message. `/quit` exits, `/abort` cancels the current turn.
 */
export async function runAgentCommand(args: string[], options: RunAgentCommandOptions = {}): Promise<number> {
  if (projectDecisionOriginRefusal() !== undefined) {
    process.stderr.write("Run must be started from the operator's own terminal, outside an agent tool process.\n");
    return 1;
  }
  const parsed = parseRunArgs(args);
  if ("help" in parsed) {
    process.stdout.write(HELP);
    return 0;
  }
  if ("error" in parsed) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }
  const toolSelection = buildRunToolFilter(parsed.allowedTools, parsed.disallowedTools);
  if ("error" in toolSelection) {
    process.stderr.write(`${toolSelection.error}\n`);
    return 2;
  }
  let outputSchema: OutputSchema | null = null;
  if (parsed.outputSchema !== null) {
    const loaded = loadOutputSchema(parsed.outputSchema, parsed.workingDir);
    if (!loaded.ok) { process.stderr.write(loaded.error + "\n"); return 2; }
    outputSchema = loaded.schema;
  }
  let promptConsumesStdin = parsed.promptFile === "-";
  if (parsed.promptFile !== null) {
    try {
      if (parsed.promptFile === "-") {
        parsed.prompt = await readRunPromptStdin(process.stdin);
      } else {
        parsed.prompt = readRunPromptFile(resolve(parsed.workingDir, parsed.promptFile));
      }
      if (parsed.prompt.trim().length === 0) throw new Error("the prompt file is empty");
    } catch (err) {
      process.stderr.write(`Cannot read prompt: ${err instanceof Error ? err.message : String(err)}\n`);
      return 2;
    }
  }
  if (parsed.stdinContext) {
    try {
      const context = await readRunStdinContext(process.stdin);
      promptConsumesStdin = true;
      if (context.length > 0) parsed.prompt += `\n\n<stdin>\n${context.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}\n</stdin>`;
    } catch (error) {
      process.stderr.write(`Cannot read stdin context: ${error instanceof Error ? error.message : String(error)}\n`);
      return 2;
    }
  }
  const config = getConfig();
  const approvalLevel = resolveBootApprovalLevel(
    parsed.noApproval,
    config.agent.approvalLevel,
  );
  let modelPin: RunModelPin | undefined;
  if (parsed.model !== null) {
    const pin = resolveRunModel(parsed.model, resolveLlmConfig(config));
    if ("error" in pin) {
      process.stderr.write(`${pin.error}\n`);
      return 2;
    }
    modelPin = pin;
  }
  // ATO-2307: in the JSON formats stdout carries JSON lines only.
  const json = parsed.outputFormat !== "text";
  const initialOutputSecrets = [
    ...runtimeKnownSecrets(config),
    ...Object.entries(process.env).flatMap(([label, value]) =>
      value && isSecretEnvName(label) ? [{ label, value, exact: true }] : []),
  ];
  const outputSafety = createRunOutputSafety({ workingDir: parsed.workingDir,
    knownSecrets: () => [...initialOutputSecrets, ...runtimeKnownSecrets(getConfig())],
    onWarning: message => process.stderr.write(`JSON output warning: ${message}\n`) });
  outputSafety.notePaths([...getStateSecretPaths(config.paths),
    ...(parsed.promptFile !== null && parsed.promptFile !== "-" ? [parsed.promptFile] : []),
    ...(parsed.outputSchema !== null && !parsed.outputSchema.trimStart().startsWith("{") ? [parsed.outputSchema] : []),
  ]);
  const tokenAccounting = createRunTokenAccounting();
  let jsonProjectionFailed = false;
  const writeJson = (event: RunJsonEvent): void => {
    const safe = outputSafety.project(event);
    jsonProjectionFailed ||= !outputSafety.available;
    process.stdout.write(JSON.stringify(safe) + "\n");
  };
  const startedAt = Date.now();

  if (parsed.outputLastMessage !== null) {
    const error = validateExportFile(resolve(parsed.workingDir, parsed.outputLastMessage), parsed.force, [parsed.workingDir], "--output-last-message");
    if (error !== null) {
      process.stderr.write(`${error}\n`);
      if (json) writeJson({ ...runFatalResultEvent(error, Date.now() - startedAt), result: null });
      return 1;
    }
  }
  // Issue #106: on only with ATOMIC_AGENT_RUN_MEMORY_TRACE; it samples until
  // the process ends, so the exit path is in it too.
  const trace = "memoryTrace" in options ? options.memoryTrace ?? null : startRunMemoryTrace(process.env, { argv: args });

  let approvalChain: Promise<unknown> = Promise.resolve();
  // Created once the runtime is up (a failed boot must not leave stdin
  // open); approvals only arrive during a turn, after that.
  let stdinLines: StdinLineQueue | null = null;

  // The hint only applies when a transport failure means "local llama is
  // down" — i.e. the active text route IS the local server. On a cloud
  // route the same category points at the provider, not at llama.
  const onLocalRoute =
    resolveLlmConfig(config).activeTextProvider === "local-llama";
  const llamaHint = onLocalRoute
    ? formatLlamaUnreachableHint(config.localModels.url)
    : null;
  const llamaUrl = onLocalRoute ? config.localModels.url : null;
  const hintShown = { value: false };
  const localModelConfigured =
    config.localModels.managed.modelId !== null || config.localModels.mode === "external";

  const runtime = await inPhase(trace, "boot", () => createAgentRuntime({
    workingDir: parsed.workingDir,
    approvalLevel,
    traceDefault: true,
    handlers: {
      onAgentEvent: (event) => {
        // Per-turn assistant-reply collection is wired through the
        // `eventHook` argument of `runTurn` (see `driveTurn`). This
        // global handler only feeds the diagnostic stderr stream so
        // the operator can watch the macro-turn lifecycle.
        const line = formatAgentEvent(event, {
          llamaHint,
          llamaUrl,
          hintShown,
          localModelConfigured,
        });
        if (line) process.stderr.write(`${line}\n`);
      },
      onApprovalRequest: (request) => {
        // A prompt that fails is a refusal, and the chain never stays
        // rejected: a rejected chain would skip every later approval and
        // leave its request unresolved, hanging the turn (ATO-802).
        approvalChain = approvalChain
          .then(async () => {
            let answer: CliApprovalAnswer;
            // Issue #95: the exact command the operator listed, in --cwd
            // or below, runs unasked; everything else asks as before.
            // The approval pins the real program, argv and folder; the
            // tool spawns exactly that (`pinnedExec`).
            const pin = request.question ? null : pinAllowedCommand(request, parsed.allowCommands, parsed.workingDir);
            // The allowed words, but nothing safe to pin: say why, so the
            // model does not retry the same words in vain.
            const notPinned = pin !== null && "refused" in pin ? pin.refused : null;
            const pinnedExec = pin !== null && !("refused" in pin) ? pin : null;
            if (pinnedExec !== null) {
              process.stderr.write(`  approved by --allow-command: ${pinnedExec.argv.join(" ")} (runs ${pinnedExec.file})\n`);
              runtime.approvals.resolve({ approvalId: request.approvalId, approved: true, reason: "cli-allow-command", pinnedExec });
              return;
            }
            try {
              answer =
                stdinLines === null || promptConsumesStdin
                  ? { approved: false, unavailable: true }
                  : await promptApproval(request, stdinLines, process.stdin.isTTY === true);
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              process.stderr.write(
                `\n  approval prompt failed (${msg}); denied\n`,
              );
              answer = { approved: false, unavailable: true };
            }
            const promptStdinReason = answer.unavailable && promptConsumesStdin
              ? "stdin was used for the prompt (--prompt-file - or --stdin-context); no approval input remains. " : "";
            if (promptStdinReason) process.stderr.write(`  approval unavailable: ${promptStdinReason}\n`);
            runtime.approvals.resolve({
              approvalId: request.approvalId,
              approved: answer.approved,
              // No reason on a person's deny: it would reach the model as
              // the user's own words (see `ApprovalDecision.reason`). An
              // unavailable approval is the system's, and says so.
              ...(answer.approved ? { reason: "cli-approved" } : {}),
              ...(answer.unavailable ? { automatic: true, unavailable: true, reason: promptStdinReason + unavailableReason(parsed.allowCommands, request.commandArgv, notPinned) } : {}),
              ...(answer.grant ? { grant: answer.grant } : {}),
              ...(answer.answer ? { answer: answer.answer } : {}),
            });
          })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            process.stderr.write(`approval could not be resolved: ${msg}\n`);
          });
      },
      onChannelStatus: (status) => {
        const suffix =
          status.lastError && status.state === "down"
            ? `: ${status.lastError}`
            : "";
        process.stderr.write(`[${status.channel}] ${status.state}${suffix}\n`);
      },
      logSinks: [createStderrSink()],
    },
  }));

  process.stderr.write(
    `atomic-agent run (chat)\n` +
      `  cwd:     ${parsed.workingDir}\n` +
      `  llama:   ${config.localModels.url}\n` +
      `  browser: ${config.browser.channel}${config.browser.headless ? " (headless)" : ""}\n` +
      `  skills:  ${formatSkillsBannerValue(
        runtime.skillCatalog.length,
        runtime.skillCatalogDropped,
      )}\n` +
      `  approval: level ${formatApprovalLevel(approvalLevel)}\n` +
      `  type /quit to exit, /abort to cancel current turn\n`,
  );

  const controller = new AbortController();
  const onSignal = (): void => controller.abort();
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  let exitCode = 0;
  let incognitoSessionId: string | null = null;
  try {
    if (unmatchedToolPatterns(toolSelection.patterns, runtime.toolRegistry.list().map(tool => tool.name)).length > 0) {
      process.stderr.write("Tool selection contains patterns with no registered match; no turn was started.\n");
      return 2;
    }
    const resumed =
      (parsed.resume ?? parsed.session) === null
        ? null
        : loadResumeSession(runtime.sessionStore, (parsed.resume ?? parsed.session)!, parsed.workingDir);
    if (resumed !== null && "error" in resumed) throw new Error(resumed.error);
    const session =
      resumed ??
      runtime.createSession(parsed.incognito ? { incognito: true } : undefined);
    if (parsed.outputFormat === "stream-json") {
      writeJson(runStartEvent({ session, resumed: resumed !== null, ...modelPin }));
    }
    const cursor = createRunJsonCursor();
    let lastReply: string | null = null;
    incognitoSessionId = parsed.incognito ? session.id : null;
    const { decisionStatus, backlogStatus, lessonStatus } = parsed;
    if (decisionStatus !== undefined || backlogStatus !== undefined || lessonStatus !== undefined) {
      // The runtime persists this decision. The ordinary turn save would
      // write the session copy loaded before the edit over its result.
      const step = inPhase(trace, "settle-gates", () => editProjectStatuses(runtime, session.id, { decisionStatus, backlogStatus, lessonStatus }));
      process.stderr.write(`${step.text}\n`);
      exitCode = step.kind === "updated" ? PROJECT_GATE_EXIT : 1;
      return exitCode;
    }
    stdinLines = promptConsumesStdin ? {
      next: async () => null, peek: async () => null, close: () => {},
    } : createStdinLineQueue({
      input: process.stdin,
      output: process.stderr,
      terminal: process.stdin.isTTY === true,
    });
    const loop = await runChatLoop({
      runtime,
      initialSession: session,
      // Only `--max-steps` becomes a ceiling. Filling in `agent.maxSteps`
      // (the leg length) made every task stop at the first leg.
      ...(parsed.maxSteps === null ? {} : { maxSteps: parsed.maxSteps }),
      team: {
        ...(parsed.director === null ? {} : { director: parsed.director }),
        ...(parsed.worker === null ? {} : { worker: parsed.worker }),
        ...(parsed.reviewer === null ? {} : { reviewer: parsed.reviewer }),
      },
      controller,
      lines: stdinLines,
      piped: process.stdin.isTTY !== true,
      questions: cliShowsQuestions({
        stdinIsTTY: process.stdin.isTTY === true,
        noApproval: parsed.noApproval,
      }),
      projectGate: { approveFirst: parsed.approve, approveVersion: parsed.approveVersion, auto: parsed.autoApproveProject },
      trace,
      ...(parsed.prompt === null ? {} : { prompt: parsed.prompt }),
      ...(toolSelection.filter === undefined ? {} : { toolFilter: toolSelection.filter }),
      publicResume: resumed !== null,
      ...(modelPin === undefined ? {} : { modelPin }),
      eventHook: (event: AgentLoopEvent) => {
        const line = runJsonEvent(event, cursor);
        if (line !== null) {
          if (parsed.outputFormat === "stream-json") writeJson(line);
        }
      },
      onUsage: usage => tokenAccounting.add(usage),
      onReply: (reply) => {
        if (reply !== null) lastReply = reply;
      },
      textOutput: !json && outputSchema === null,
    });
    const finalSession = loop.session;
    if (!parsed.incognito) inPhase(trace, "session-save", () => runtime.sessionStore.save(finalSession));
    inPhase(trace, "result-print", () => process.stderr.write(
      `${JSON.stringify(
        {
          sessionId: finalSession.id,
          status: finalSession.status,
          turnCount: finalSession.turnCount,
          stepCount: finalSession.stepCount,
          lastError: finalSession.lastError,
        },
        null,
        2,
      )}\n`,
    ));
    // `stalled` means the step budget ran out with nothing produced —
    // that is not success, and a CI job watching this exit code must not
    // read it as one. Only `completed` (and a clean EOF on an idle
    // session) count as 0.
    if (isFailedSessionStatus(finalSession.status) || loop.projectGate === "refused") {
      exitCode = 1;
    } else if (loop.projectGate === "waiting") {
      exitCode = PROJECT_GATE_EXIT;
    }
    let structured = outputSchema !== null && exitCode === 0 && !controller.signal.aborted
      ? settleStructuredAnswer(lastReply, outputSchema) : null;
    if (structured?.ok && outputSchema !== null) {
      const projected = outputSafety.project({ type: "result", structuredOutput: structured.value });
      if (!outputSafety.available) structured = { ok: false, error: "Run JSON output unavailable." };
      else {
        if (JSON.stringify(projected.structuredOutput) !== JSON.stringify(structured.value)) {
          process.stderr.write("JSON output warning: structured output was masked after schema validation.\n");
        }
        structured = { ok: true, value: projected.structuredOutput };
      }
    }
    if (json && !outputSafety.available) exitCode = 1;
    if (structured !== null && !structured.ok) { exitCode = 3; process.stderr.write(structured.error + "\n"); }
    if (outputSchema !== null && controller.signal.aborted) exitCode = 1;
    const publishedReply = outputSchema === null ? lastReply : structured?.ok ? JSON.stringify(structured.value) : null;
    if (!json && structured?.ok && exitCode === 0) process.stdout.write(JSON.stringify(structured.value) + "\n");
    let outputError: string | null = null;
    if (exitCode === 0 && !controller.signal.aborted && publishedReply !== null && parsed.outputLastMessage !== null) {
      outputError = writeExportFile(resolve(parsed.workingDir, parsed.outputLastMessage), publishedReply!, parsed.force, [parsed.workingDir], "--output-last-message");
      if (outputError !== null) { process.stderr.write(`${outputError}\n`); exitCode = 1; }
    }
    if (json) {
      writeJson(
        { ...runResultEvent({
          session: finalSession,
          reply: publishedReply,
          durationMs: Date.now() - startedAt,
          isError: exitCode !== 0,
          tokenUsage: tokenAccounting.snapshot(),
        }), ...(outputError === null ? {} : { outputError }),
          ...(structured === null ? {} : structured.ok ? { structuredOutput: structured.value } : { schemaError: structured.error }) },
      );
    }
    if (jsonProjectionFailed) exitCode = 1;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`fatal: ${msg}\n`);
    if (json) writeJson(runFatalResultEvent(msg, Date.now() - startedAt));
    exitCode = 1;
  } finally {
    // Issue #104: from here the process ends within the hard deadline
    // with this run's exit code, whatever still holds the event loop.
    inPhase(trace, "hard-exit-arm", () => armHardExitDeadline(() => exitCode));
    inPhase(trace, "stdin-close", () => stdinLines?.close());
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    // The incognito chat goes before the store closes; one the delete
    // misses is swept at the next start.
    if (incognitoSessionId !== null) {
      const id = incognitoSessionId;
      inPhase(trace, "incognito-discard", () => runtime.discardIncognitoSession?.(id));
    }
    await inPhase(trace, "shutdown", () => shutdownWithin(runtime, RUN_SHUTDOWN_GRACE_MS, trace?.phaseHook("shutdown:")));
  }
  return exitCode;
}

/**
 * How long `run` waits for the runtime's teardown before returning its
 * exit code anyway (issue #100). The session was saved before it; what a
 * teardown that hangs (a telemetry flush with no network, a server that
 * never closes) would still do is not worth a process that never ends.
 */
export const RUN_SHUTDOWN_GRACE_MS = 5_000;

async function shutdownWithin(runtime: Pick<AgentRuntime, "shutdown">, graceMs: number, onPhase?: PhaseHook): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<"expired">((resolve) => {
    // Kept referenced: a teardown stuck on a promise with nothing else
    // holding the event loop must still reach the exit code, not end at 0.
    timer = setTimeout(() => resolve("expired"), graceMs);
  });
  const outcome = await Promise.race([
    runtime.shutdown(onPhase === undefined ? undefined : { onPhase }).then(() => "done" as const, () => "done" as const),
    expired,
  ]);
  if (timer !== undefined) clearTimeout(timer);
  if (outcome === "expired") {
    process.stderr.write(`atomic-agent did not finish shutting down within ${graceMs / 1000} s; exiting anyway (the session is saved)\n`);
  }
}

import { resolveStateDir } from "../config/index.js";
import { isVerifiedOperatorProcess } from "../sandbox/usage-operator-context.js";
import { BOARD_LANES } from "../tasks/task-board-lanes.js";
import { findReusableServe, loopbackBaseUrl, verifyLaunchServe } from "./launch-serve.js";
import { readServeKeyFromStdin } from "./serve-api-key-input.js";
import { CLI_TOOL_CONSENT_REFUSED } from "./runtime-tool-boundary.js";

export const TASK_BOARD_COMMANDS = new Set(["board", "move", "assign", "comment", "depends"]);

export const TASK_BOARD_HELP = [
  "  board [--limit N] [--json]          List a bounded owner-only board",
  "  move <id> <lane> [--note <text>]    Set a card's display lane",
  "  assign <id> <profile|none>         Set or clear a display assignee",
  "  comment <id> [text...]             Read or append a card comment",
  "  depends <id> [id...|none]          Read, replace or clear a card's dependencies",
  "    Board commands use a verified local serve in this folder.",
  "    Set ATOMIC_AGENT_API_KEY or put --api-key-stdin immediately after the subcommand.",
];

type BoardRequest = {
  path: string;
  body?: Record<string, unknown>;
  boardText?: boolean;
};

function isTaskId(value: string | undefined): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value);
}

function requestFor(sub: string, args: string[]): BoardRequest | null {
  if (sub === "board") {
    let boardText = true;
    const query = new URLSearchParams();
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--json" && boardText) {
        boardText = false;
      } else if (args[i] === "--limit" && !query.has("limit")) {
        const value = args[++i];
        if (!value || !/^[0-9]+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) return null;
        query.set("limit", value);
      } else return null;
    }
    const suffix = query.size ? `?${query}` : "";
    return { path: `/api/task-board${suffix}`, boardText };
  }
  const [id, ...rest] = args;
  if (!isTaskId(id)) return null;
  const path = `/api/tasks/${encodeURIComponent(id)}/board`;
  switch (sub) {
    case "move": {
      const [lane, noteFlag, note] = rest;
      if (!BOARD_LANES.some(known => known === lane)) return null;
      if (rest.length === 1) return { path, body: { lane } };
      return rest.length === 3 && noteFlag === "--note" ? { path, body: { lane, note } } : null;
    }
    case "assign": {
      const [profile] = rest;
      return rest.length === 1 && profile && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(profile)
        ? { path, body: { assignee: profile === "none" ? null : profile } } : null;
    }
    case "comment":
      return { path: `${path}/comments`, ...(rest.length ? { body: { text: rest.join(" ") } } : {}) };
    case "depends":
      if (rest.length === 0) return { path: `${path}/dependencies` };
      if (rest.length === 1 && rest[0] === "none") return { path, body: { dependsOn: [] } };
      return rest.every(isTaskId) ? { path, body: { dependsOn: rest } } : null;
    default:
      return null;
  }
}

function formatBoard(value: unknown): string {
  if (!value || typeof value !== "object" || !("cards" in value) || !Array.isArray(value.cards)) {
    throw new Error("invalid board response");
  }
  const rows = new Map(BOARD_LANES.map(lane => [lane, [] as string[]]));
  for (const card of value.cards) {
    const id = typeof card?.task?.id === "string" ? card.task.id : undefined;
    if (!isTaskId(id)) continue;
    const assignee = typeof card.assignee === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(card.assignee)
      ? `  @${card.assignee}` : "";
    rows.get(card.lane)?.push(`  ${id}${assignee}`);
  }
  return [...rows].flatMap(([lane, cards]) => [`${lane} (${cards.length})`, ...cards]).join("\n");
}

export interface TaskBoardCommandDeps {
  isOperator?: () => boolean;
  findServe?: typeof findReusableServe;
  verifyServe?: typeof verifyLaunchServe;
  stateDir?: () => string;
  cwd?: () => string;
  readToken?: (stdin: boolean) => Promise<string | null>;
  fetch?: typeof fetch;
  write?: (text: string) => void;
  writeError?: (text: string) => void;
}

async function defaultToken(stdin: boolean): Promise<string | null> {
  if (!stdin) return process.env.ATOMIC_AGENT_API_KEY?.trim() || null;
  const result = await readServeKeyFromStdin();
  return "key" in result ? result.key : null;
}

/** Stateful board operations go through the existing authenticated local API. */
export async function taskBoardCommand(sub: string, args: string[], deps: TaskBoardCommandDeps = {}): Promise<number> {
  const write = deps.write ?? ((text: string) => { process.stdout.write(text); });
  const writeError = deps.writeError ?? ((text: string) => { process.stderr.write(text); });
  const fail = (message: string, code = 1): number => {
    writeError(`task ${sub}: ${message}\n`);
    return code;
  };
  if (args.length === 1 && args[0] === "--help") {
    write(TASK_BOARD_HELP.join("\n") + "\n");
    return 0;
  }
  const stdin = args[0] === "--api-key-stdin";
  const request = requestFor(sub, stdin ? args.slice(1) : args);
  if (!request) return fail("invalid arguments (see task --help)", 2);
  const isOperator = deps.isOperator ?? isVerifiedOperatorProcess;
  if (!isOperator()) return fail("local operator process could not be verified", CLI_TOOL_CONSENT_REFUSED);
  try {
    const serve = await (deps.findServe ?? findReusableServe)((deps.stateDir ?? resolveStateDir)(), (deps.cwd ?? process.cwd)());
    if (!serve || serve.baseUrl !== loopbackBaseUrl(serve.port)) return fail("no verified local serve in this folder");
    if (!isOperator()) return fail("local operator process could not be verified", CLI_TOOL_CONSENT_REFUSED);
    const token = await (deps.readToken ?? defaultToken)(stdin);
    if (!token || /[\s\u0000-\u001f\u007f]/u.test(token)) return fail("supply a bearer key via ATOMIC_AGENT_API_KEY or --api-key-stdin");
    if (!await (deps.verifyServe ?? verifyLaunchServe)(serve)) return fail("local serve identity changed");
    if (!isOperator()) return fail("local operator process could not be verified", CLI_TOOL_CONSENT_REFUSED);
    const send = deps.fetch ?? fetch;
    const headers = new Headers({ Authorization: `Bearer ${token}` });
    if (request.body) headers.set("content-type", "application/json");
    const response = await send(new URL(request.path, serve.baseUrl), {
      method: request.body ? "POST" : "GET",
      headers,
      ...(request.body ? { body: JSON.stringify(request.body) } : {}),
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return fail(`serve refused the request (HTTP ${response.status})`);
    const value: unknown = await response.json();
    write((request.boardText ? formatBoard(value) : JSON.stringify(value, null, 2)) + "\n");
    return 0;
  } catch {
    return fail("the local task board request failed");
  }
}

/**
 * ATO-2172: `atag launch <claude|codex|opencode> [--model <id>] [--print-env] [-- args]`.
 *
 * Starts another coding CLI pointed at this machine's `atag serve`, the way
 * `ollama launch claude` points Claude Code at Ollama: find the binary on
 * PATH, reuse or start a serve (launch-serve.ts), authenticate locally
 * with the owner credential, issue a restricted named launch token,
 * build the CLI's filtered env and args
 * (launch-integrations.ts), run it with the terminal attached and exit
 * with its exit code. Nothing is written to the CLI's own config files.
 *
 * The key is never printed: `--print-env` shows every variable but the
 * secret ones, which it masks.
 */

import { spawn as nodeSpawn, type SpawnOptions } from "node:child_process";
import { constants as osConstants } from "node:os";

import { resolveStateDir } from "../config/index.js";
import { findLaunchBinary } from "./launch-binary.js";
import { absoluteLaunchPath, launchPathEnvironment } from "./launch-path.js";
import {
  DEFAULT_LAUNCH_MODEL,
  findLaunchIntegration,
  LAUNCH_INTEGRATIONS,
  type LaunchIntegration,
  type LaunchPlan,
} from "./launch-integrations.js";
import { launchChoices, pickLaunchIntegration } from "./launch-picker.js";
import {
  findReusableServe,
  loopbackBaseUrl,
  serveAcceptsKey,
  startLaunchServe,
  verifyLaunchServe,
  type LaunchServe,
  type LaunchServeDeps,
} from "./launch-serve.js";
import { resolveServeApiKey } from "./serve-api-key.js";
import { issueLaunchToken, type LaunchTokenResult } from "./launch-token.js";
import { pruneDeadHttpLaunchTokens } from "../http/http-token-store.js";
import { launchChildEnv } from "./launch-child-env.js";
import { AGENT_TOOL_CHILD_ENV, isSecretEnvName } from "../sandbox/command-env.js";
import { resolveWindowsCliInvocation, type CliInvocation } from "../llm/provider/subscription-cli/windows-cli-shim.js";

import { defaultPrintEnvShell, formatCommandLine, formatEnvLine, formatPowerShellInvocation, parsePrintEnvShell, PRINT_ENV_SHELLS, type PrintEnvShell } from "./print-env-format.js";
import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";

export const LAUNCH_HELP = [
  "Usage: atomic-agent launch [<agent>] [--model <id>] [--print-env] [-- <agent args>]",
  "",
  "Start another coding CLI on Atomic Agent: it talks to `atag serve` on this machine",
  "(reused when one already runs in this folder, else started for this run and stopped after).",
  "",
  "Agents:",
  ...LAUNCH_INTEGRATIONS.map((i) => `  ${i.id.padEnd(9)} ${i.displayName} (${i.installHint})`),
  "",
  "Without a name, lists available CLIs; an interactive terminal asks which to start.",
  "",
  "Options:",
  "  --model <id>   Model name the CLI sends (default atomic-agent). The model active in",
  "                 Atomic Agent answers whatever the name is.",
  "  --print-env    Print the environment and command instead of running it (keys masked)",
  "  --shell <s>    Preview syntax: posix or powershell",
  "                 Windows defaults to PowerShell even from cmd.exe; use PowerShell to run it.",
  "  -- <args>      Passed to the agent unchanged, e.g. atag launch codex -- exec \"fix the tests\"",
  "",
  "Answers come from the Atomic Agent turn path (/v1/messages, /v1/responses, /v1/chat/completions):",
  "the agent runs its own tools; the launched CLI's own tool calls are not offered to the model.",
  "",
  "A launch token acts as member limited to six compatibility routes on that serve PID,",
  "while the launch process is alive (the client lifetime). It is a bearer credential:",
  "any local process that knows the token can use it; it does not authenticate the calling process.",
  "",
  "Approvals: a serve started here refuses every approval prompt at once (the CLI cannot show one),",
  "so the turn answers in text; a reused serve asks in http://127.0.0.1:<port>/panel.",
].join("\n");

export const MASKED = "<hidden: dedicated launch token>";

/**
 * Where approvals go (ATO-2172 review): the launched CLI never shows
 * one. A serve started here refuses them at once; a reused one asks in
 * its /panel page.
 */
export function launchApprovalNote(serve: { baseUrl: string; started: boolean }): string {
  return serve.started
    ? `launch: approvals are refused on this serve (the CLI cannot show them); what needs one comes back as text. To approve instead, run \`atag serve\` yourself and open http://127.0.0.1:<port>/panel\n`
    : `launch: approval prompts from this serve wait in ${serve.baseUrl}/panel (or the desktop app)\n`;
}

export interface LaunchArgs {
  readonly integration: LaunchIntegration | null;
  readonly model: string | null;
  readonly printEnv: boolean;
  readonly shell: PrintEnvShell | null;
  readonly extraArgs: readonly string[];
}

export function parseLaunchArgs(args: readonly string[]): LaunchArgs | { error: string } | "help" {
  const dash = args.indexOf("--");
  const own = dash === -1 ? args : args.slice(0, dash);
  const extraArgs = dash === -1 ? [] : args.slice(dash + 1);
  let name: string | undefined;
  let model: string | null = null;
  let printEnv = false;
  let shell: PrintEnvShell | null = null;
  for (let i = 0; i < own.length; i++) {
    const arg = own[i] as string;
    if (arg === "-h" || arg === "--help") return "help";
    if (arg === "--print-env") printEnv = true;
    else if (arg === "--shell" || arg.startsWith("--shell=")) {
      const value = arg === "--shell" ? own[++i] : arg.slice("--shell=".length);
      shell = value ? parsePrintEnvShell(value) : null;
      if (!shell) return { error: `--shell expects one of: ${PRINT_ENV_SHELLS.join(", ")}` };
    } else if (arg === "--model") {
      const value = own[i + 1];
      if (!value || value.startsWith("-")) return { error: "--model expects a model id" };
      model = value;
      i++;
    } else if (arg.startsWith("--model=")) {
      model = arg.slice("--model=".length);
      if (!model) return { error: "--model expects a model id" };
    } else if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
    else if (name === undefined) name = arg;
    else return { error: `unexpected argument ${arg} (put the agent's own arguments after --)` };
  }
  if (shell !== null && !printEnv) return { error: "--shell requires --print-env" };
  if (!name) return { integration: null, model, printEnv, shell, extraArgs };
  const integration = findLaunchIntegration(name);
  if (!integration) {
    return { error: `unknown agent ${name} (one of: ${LAUNCH_INTEGRATIONS.map((i) => i.id).join(", ")})` };
  }
  return { integration, model, printEnv, shell, extraArgs };
}

/** Mask raw values before shell quoting, including credentials embedded in JSON/argv. */
export function formatPrintEnv(
  binary: string,
  plan: LaunchPlan,
  shell: PrintEnvShell = "posix",
  known: readonly KnownSecret[] = knownSecretsFromEnv(),
  resolveInvocation?: (binary: string, args: readonly string[]) => CliInvocation,
): string {
  const secrets = [...known, ...knownSecretsFromEnv(plan.env), ...plan.secretEnv.flatMap(name => {
    const value = plan.env[name];
    return value ? [{ value, label: name }] : [];
  })];
  const mask = (value: string): string => maskSecrets(value, secrets);
  const lines = Object.entries(plan.env).map(([name, value]) => formatEnvLine(
    shell, name, value !== "" && (isSecretEnvName(name) || plan.secretEnv.includes(name)) ? MASKED : mask(value),
  ));
  const invocation = shell === "powershell" ? resolveInvocation?.(mask(binary), plan.args.map(mask)) : undefined;
  lines.push(invocation !== undefined
    ? formatPowerShellInvocation({ ...invocation, command: mask(invocation.command) })
    : formatCommandLine(shell, mask(binary), plan.args.map(mask)));
  return `${lines.join("\n")}\n`;
}

export interface LaunchCommandDeps {
  readonly isTTY?: () => boolean;
  readonly ask?: (prompt: string) => Promise<string>;
  readonly platform?: NodeJS.Platform;
  readonly write?: (text: string) => void;
  readonly writeErr?: (text: string) => void;
  readonly stateDir?: () => string;
  readonly cwd?: () => string;
  readonly env?: NodeJS.ProcessEnv;
  /** Override the absolute-PATH executable resolver (test seam). */
  readonly findBinary?: (binary: string) => string | null;
  readonly findServe?: (stateDir: string, cwd: string) => Promise<LaunchServe | null>;
  readonly startServe?: (stateDir: string, cwd: string) => Promise<LaunchServe | { readonly error: string }>;
  readonly checkKey?: (baseUrl: string, token: string) => Promise<boolean>;
  readonly verifyServe?: (serve: LaunchServe) => Promise<boolean>;
  readonly resolveKey?: (given: string | null, stateDir: string) => { key: string } | { error: string };
  readonly spawn?: typeof nodeSpawn;
  readonly serveDeps?: LaunchServeDeps;
  readonly issueToken?: (stateDir: string, serverPid: number) => LaunchTokenResult;
}

export async function launchCommand(args: string[], deps: LaunchCommandDeps = {}): Promise<number> {
  const write = deps.write ?? ((t: string) => void process.stdout.write(t));
  const writeErr = deps.writeErr ?? ((t: string) => void process.stderr.write(t));
  const env = deps.env ?? process.env;
  if (Object.entries(env).some(([name, value]) => name.toUpperCase() === AGENT_TOOL_CHILD_ENV && !!value)) {
    writeErr("launch: only the person at the terminal can launch a coding client; agent tool children are refused\n");
    return 1;
  }
  const parsed = parseLaunchArgs(args);
  if (parsed === "help") {
    write(`${LAUNCH_HELP}\n`);
    return 0;
  }
  if ("error" in parsed) {
    writeErr(`launch: ${parsed.error}\n\n${LAUNCH_HELP}\n`);
    return 2;
  }
  const cwd = (deps.cwd ?? (() => process.cwd()))();
  const found = new Map<string, string | null>();
  const findBinary = (b: string): string | null => {
    if (!found.has(b)) found.set(b, (deps.findBinary ?? ((name: string) => findLaunchBinary(name, env)))(b));
    return found.get(b) ?? null;
  };
  let integration = parsed.integration;
  if (integration === null) {
    const picked = await pickLaunchIntegration(launchChoices(findBinary), { write, writeErr, isTTY: deps.isTTY, ask: deps.ask });
    if (picked.kind === "done") return picked.code;
    integration = picked.integration;
  }
  const binaryPath = findBinary(integration.binary);
  if (!binaryPath && !parsed.printEnv) {
    writeErr(
      `launch: ${integration.displayName} is not installed (${absoluteLaunchPath(env) === "" ? "no absolute PATH entries; empty, dot and relative entries are ignored" : `no \`${integration.binary}\` on absolute PATH`}).\n` +
        `Install it with: ${integration.installHint}\n`,
    );
    return 1;
  }

  const stateDir = (deps.stateDir ?? resolveStateDir)();
  if (!pruneDeadHttpLaunchTokens(stateDir).ok) writeErr("launch: could not clean stale launch token entries\n");
  const findServe = deps.findServe ?? ((s: string, c: string) => findReusableServe(s, c, deps.serveDeps));
  let serve = await findServe(stateDir, cwd);
  if (parsed.printEnv) {
    // Printing starts nothing: a serve started here would stop as soon as
    // this process exits.
    const baseUrl = serve?.baseUrl ?? loopbackBaseUrl(8787);
    if (!serve) writeErr(`launch: no atag serve runs in ${cwd}; start one with: atag serve --cwd .\n`);
    const previewPlan = buildPlan(integration, parsed, baseUrl, MASKED);
    const plan = { ...previewPlan, env: { ...previewPlan.env, PATH: absoluteLaunchPath(env) } };
    const platform = deps.platform ?? process.platform;
    try {
      const resolveInvocation = platform === "win32"
        ? (binary: string, args: readonly string[]) => launchInvocation(binary, args, env, platform) : undefined;
      write(formatPrintEnv(binaryPath ?? integration.binary, plan,
        parsed.shell ?? defaultPrintEnvShell(platform), knownSecretsFromEnv(env), resolveInvocation));
      return 0;
    } catch {
      writeErr("launch: cannot represent the client invocation safely in this preview\n");
      return 1;
    }
  }
  const given = env.ATOMIC_AGENT_API_KEY?.trim() || null;
  const key = (deps.resolveKey ?? resolveServeApiKey)(given, stateDir);
  if ("error" in key) {
    writeErr("launch: could not resolve the serve owner credential\n");
    return 1;
  }
  if (!serve) {
    writeErr(`launch: starting atag serve for ${cwd} ...\n`);
    const started = await (deps.startServe ?? ((s: string, c: string) => startLaunchServe(s, c, { ...deps.serveDeps, env: launchPathEnvironment(env), apiKey: key.key })))(stateDir, cwd);
    if ("error" in started) {
      writeErr(`launch: ${started.error}\n`);
      return 1;
    }
    serve = started;
  }
  if (!Number.isSafeInteger(serve.pid) || serve.pid <= 0 ||
      !serve.started && !await (deps.verifyServe ?? (s => verifyLaunchServe(s, deps.serveDeps)))(serve)) {
    writeErr("launch: cannot verify the target serve process identity and listening port\n");
    return 1;
  }
  if (!(await (deps.checkKey ?? serveAcceptsKey)(serve.baseUrl, key.key))) {
    writeErr(
      `launch: the atag serve on port ${serve.port} does not accept the key or cannot enforce launch tokens. ` +
        "Use a current serve with the owner credential from ATOMIC_AGENT_API_KEY or <stateDir>/serve-api.key.\n",
    );
    return 1;
  }

  const credential = (deps.issueToken ?? issueLaunchToken)(stateDir, serve.pid);
  if (!credential.ok) {
    writeErr("launch: could not create a process-bound client token\n");
    return 1;
  }
  let released = false;
  const release = (): void => { if (!released) { credential.release(); released = true; } };
  // Revoke before waiting for a client that might ignore the forwarded signal.
  const revokeOnSignal = (): void => { try { release(); } catch { writeErr("launch: could not revoke client token; exit launch to invalidate it\n"); } };
  process.once("SIGTERM", revokeOnSignal);
  process.once("SIGHUP", revokeOnSignal);
  try {
    const plan = buildPlan(integration, parsed, serve.baseUrl, credential.token);
    writeErr(`launch: ${integration.displayName} on Atomic Agent at ${serve.baseUrl}\n`);
    writeErr(launchApprovalNote(serve));
    return await runChild(binaryPath as string, plan, launchChildEnv(env, key.key), deps.spawn ?? nodeSpawn, writeErr);
  } catch {
    writeErr("launch: could not run the coding client\n");
    return 1;
  } finally {
    process.off("SIGTERM", revokeOnSignal);
    process.off("SIGHUP", revokeOnSignal);
    try { release(); }
    catch { writeErr("launch: could not revoke client token; process exit invalidates it\n"); }
  }
}

function buildPlan(integration: LaunchIntegration, parsed: LaunchArgs, baseUrl: string, token: string): LaunchPlan {
  return integration.build({
    baseUrl,
    token,
    model: parsed.model ?? DEFAULT_LAUNCH_MODEL,
    modelGiven: parsed.model !== null,
    extraArgs: parsed.extraArgs,
  });
}

/** Shared Windows resolution for both execution and the printable preview. */
function launchInvocation(binary: string, args: readonly string[], env: NodeJS.ProcessEnv, platform = process.platform): CliInvocation {
  return platform === "win32" && /\.(cmd|bat)$/i.test(binary)
    ? resolveWindowsCliInvocation({ binary, args, env, platform })
    : { command: binary, args: [...args], windowsVerbatimArguments: false };
}

/**
 * Run the CLI with this terminal and forward its exit code. While it runs,
 * Ctrl+C belongs to the CLI (it is in the same process group and gets the
 * signal itself), so this process ignores SIGINT and passes SIGTERM and
 * SIGHUP on.
 */
export function runChild(
  binaryPath: string,
  plan: LaunchPlan,
  baseEnv: NodeJS.ProcessEnv,
  spawn: typeof nodeSpawn,
  writeErr: (text: string) => void,
): Promise<number> {
  const env = launchPathEnvironment({ ...launchChildEnv(baseEnv), ...plan.env });
  const invocation = launchInvocation(binaryPath, plan.args, env);
  const options: SpawnOptions = { stdio: "inherit", env, shell: false,
    ...(invocation.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) };
  const child = spawn(invocation.command, invocation.args, options);
  const ignore = (): void => undefined;
  const forward = (sig: NodeJS.Signals) => (): void => {
    try {
      child.kill(sig);
    } catch {
      // Already gone.
    }
  };
  const onTerm = forward("SIGTERM");
  const onHup = forward("SIGHUP");
  process.on("SIGINT", ignore);
  process.on("SIGTERM", onTerm);
  process.on("SIGHUP", onHup);
  const cleanup = (): void => {
    process.off("SIGINT", ignore);
    process.off("SIGTERM", onTerm);
    process.off("SIGHUP", onHup);
  };
  return new Promise((resolveCode) => {
    child.once("error", () => {
      cleanup();
      writeErr("launch: could not run the coding client\n");
      resolveCode(1);
    });
    child.once("exit", (code, signal) => {
      cleanup();
      if (code !== null) return resolveCode(code);
      const num = signal ? (osConstants.signals as Record<string, number>)[signal] : undefined;
      resolveCode(num ? 128 + num : 1);
    });
  });
}

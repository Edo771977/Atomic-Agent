import { BrowserShutdownUncertainError } from "../tools/browser/windows-chrome-job.js";
/** Human-only scenario operations. No model tool, trace or persistent parameter sink. */
import { exportScenario } from "./scenario-export.js";
import { withExplicitBrowserApprovals } from "../approval/explicit-browser-approval.js";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { isInside } from "../approval/fanout-scope.js";
import { withApprovalPresentation } from "../approval/approval-presentation.js";
import { readAdmittedFile } from "../tools/read-scope/read-admitted-file.js";
import { parseScenarioContract, ScenarioParameterError, type ScenarioContract, type ScenarioParameterPrompt } from "../tools/browser/scenario-contract.js";
import { createScenarioStore, type ScenarioStoreDependencies } from "../tools/browser/scenario-store.js";
import { ScenarioCheckError } from "../tools/browser/scenario-check.js";
import { createScenarioReplay, SCENARIO_REPLAY_LIMITS, type ScenarioReplayDependencies } from "../tools/browser/scenario-replay.js";
import type { ToolContext } from "../tools/tool-registry.js";

export interface ScenarioConsumerDependencies extends ScenarioStoreDependencies {
  enabled(): boolean;
  browserEnabled(): boolean;
  backend(): ScenarioReplayDependencies["backend"];
  policy(): ScenarioReplayDependencies["policy"];
  dispatchGuard: ScenarioReplayDependencies["dispatchGuard"];
  onDispatch: ScenarioReplayDependencies["onDispatch"];
  onUntrustedOutput: ScenarioReplayDependencies["onUntrustedOutput"];
  maskOutput(text: string): string;
  knownSecrets?: ScenarioReplayDependencies["knownSecrets"];
}
export interface ScenarioPresentation {
  /** Receives a masked preflight summary or the exact admitted export, never a parameter answer. */
  present(text: string): void;
  requestParameter(parameter: ScenarioParameterPrompt, signal: AbortSignal, maskOutput: (text: string) => string): Promise<string | null>;
}
export interface ScenarioCommandResult { ok: boolean; text: string; untrusted?: true }
export const SCENARIO_DISABLED = "Scenario replay is disabled. Set browser.scenarios.enabled=true and reload configuration.";
const MAX_FILE = 262144;
function bounded(text: string): string {
  const marker = "[scenario output truncated]", lines: string[] = []; let bytes = 0;
  for (const line of text.split("\n")) {
    const size = Buffer.byteLength(line) + 1;
    if (bytes + size + Buffer.byteLength(marker) > SCENARIO_REPLAY_LIMITS.outputBytes) { lines.push(marker); break; }
    lines.push(line); bytes += size;
  }
  return lines.join("\n");
}
const key = (path: string) => process.platform === "win32" || process.platform === "darwin" ? path.toLowerCase() : path;
const inside = (root: string, file: string) => isInside(key(root), key(file));
const refusal = () => Error("Choose an ordinary scenario JSON file inside this project; ask the human to review the file and retry.");
const same = (a: Awaited<ReturnType<typeof stat>>, b: Awaited<ReturnType<typeof stat>>) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
const stat = (path: string) => lstat(path, { bigint: true });
function parseCommand(raw: string): { verb: "list" | "save" | "trust" | "replay"; value: string } | { verb: "export"; value: string; path: string } | null {
  const output = /^export +([a-z0-9][a-z0-9_-]{0,63}) +"([^"]+)"$/u.exec(raw.trim());
  if (output) return { verb: "export", value: output[1]!, path: output[2]! };
  if (raw === "list") return { verb: "list", value: "" };
  const match = /^(save|trust|replay)\s+([^\0\r\n]+)$/.exec(raw.trim());
  if (!match) return null;
  let value = match[2]!.trim();
  if (value.startsWith('"') || value.startsWith("'")) {
    if (value.length < 2 || value.at(-1) !== value[0]) return null;
    value = value.slice(1, -1);
  }
  if (!value || match[1] !== "save" && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value)) return null;
  return { verb: match[1] as "save" | "trust" | "replay", value };
}
function sites(scenario: Readonly<ScenarioContract>): string[] {
  return [...new Set(scenario.steps.flatMap(step => {
    if (!step.url) return step.kind === "search" ? [step.engine ?? "google"] : [];
    try { const url = new URL(step.url); return [url.protocol === "file:" ? "local project file" : url.origin === "null" ? url.protocol : url.origin]; }
    catch { return ["unknown site"]; }
  }))];
}
export function createScenarioConsumer(deps: ScenarioConsumerDependencies) {
  // Session IDs can be reused by an import/new birth. Trust must not cross it.
  const stores = new Map<string, { birth: string | undefined; store: ReturnType<typeof createScenarioStore> }>();
  const active = (ctx: ToolContext) => {
    ctx.signal.throwIfAborted();
    if (ctx.incognito || deps.memoryEnabled(ctx) !== true) throw Error("Scenarios require notes memory and a non-incognito session. Choose an ordinary session, enable memory, then retry.");
  };
  const browserOnly = (scenario: Readonly<ScenarioContract>) => {
    if (scenario.steps.some(step => step.kind === "screen")) throw Error("Screen steps are unavailable in this consumer. Ask the human to review a browser-only scenario.");
  };
  async function readInput(value: string, ctx: ToolContext) {
    // Both spellings stay within this project; ordinary in-project links are allowed.
    // Canonical identity is pinned before any asynchronous approval/read boundary.
    if (/^(?:\\\\|\/\/)/.test(value) || value.includes("\0")) throw refusal();
    const named = isAbsolute(value) ? resolve(value) : resolve(ctx.workingDir, value);
    const project = await realpath(ctx.workingDir);
    const target = await realpath(named);
    if (!inside(project, target)) throw refusal();
    const before = await stat(target);
    if (!before.isFile() || before.nlink > 1n || before.size > BigInt(MAX_FILE)) throw refusal();
    for (const input of [...deps.protectedInputs(), ...(deps.approval.trustConfigPaths ?? [])]) {
      // Check aliases too, including a hardlink to a protected regular file.
      const protectedPath = resolve(input);
      if (inside(protectedPath, named) || inside(protectedPath, target)) throw refusal();
      try {
        const canonical = await realpath(protectedPath);
        if (inside(canonical, target)) throw refusal();
        const protectedInfo = await stat(canonical);
        if (protectedInfo.dev === before.dev && protectedInfo.ino === before.ino) throw refusal();
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    for (const path of new Set([named, target])) {
      if (await deps.checkRead("scenario.save", { path }, ctx, "os.fs.read") !== null) throw refusal();
    }
    const verify = async () => {
      active(ctx);
      if (key(await realpath(named)) !== key(target) || key(await realpath(ctx.workingDir)) !== key(project) || !same(before, await stat(target))) throw refusal();
    };
    await verify();
    const args = { path: target };
    await deps.onDispatch("os.fs.read", args, ctx);
    if (await deps.dispatchGuard("os.fs.read", args, ctx)) throw refusal();
    await verify();
    const bytes = await readAdmittedFile(target, MAX_FILE, ctx.signal, true);
    await verify();
    return {
      raw: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      async verify() {
        await verify();
        if (await deps.dispatchGuard("os.fs.read", args, ctx)) throw refusal();
        if (!bytes.equals(await readAdmittedFile(target, MAX_FILE, ctx.signal, true, before))) throw refusal();
        await verify();
      },
    };
  }
  return {
    async execute(raw: string, ctx: ToolContext, ui: ScenarioPresentation, sessionBirth?: string): Promise<ScenarioCommandResult> {
      if (!deps.enabled()) return { ok: false, text: SCENARIO_DISABLED };
      let replaying = false;
      try {
        active(ctx);
        const command = parseCommand(raw);
        if (!command) return { ok: false, text: "Usage: /scenario list | save <project-file.json> | export <name> \"<path>.json\" | trust <name> | replay <name>" };
        let owned = stores.get(ctx.sessionId);
        if (!owned || owned.birth !== sessionBirth) { owned = { birth: sessionBirth, store: createScenarioStore(deps) }; stores.set(ctx.sessionId, owned); }
        const store = owned.store;
        return await withApprovalPresentation({ captureMask: () => deps.maskOutput, beginWait: () => () => {} }, async () => {
          const checkText = (scenario: Readonly<ScenarioContract>) => {
            if (scenario.steps.some(step => step.kind === "value" && step.value !== undefined && deps.maskOutput(step.value) !== step.value))
              throw new ScenarioParameterError("private-value");
            if (scenario.steps.some(step => step.kind === "text" && deps.maskOutput(step.text) !== step.text))
              throw new ScenarioParameterError("confidential");
          };
          if (command.verb === "save") {
            const { raw, verify } = await readInput(command.value, ctx), scenario = parseScenarioContract(raw);
            if (!scenario) throw refusal();
            browserOnly(scenario);
            checkText(scenario);
            if (scenario.steps.some(s => s.kind === "type" && s.text !== undefined && deps.maskOutput(s.text) !== s.text))
              throw new ScenarioParameterError("private-value");
            const saved = await store!.save(raw, ctx, {
              present: preview => ui.present(deps.maskOutput(preview)), verify,
            });
            await store!.forgetTrust(saved.name, ctx);
            return { ok: true, text: deps.maskOutput(`Saved ${saved.name} · ${saved.hash}. Content is not trusted; use /scenario trust ${saved.name}.`) };
          }
          if (command.verb === "list") {
            const rows: string[] = [];
            for (const name of await store!.list(ctx)) {
              const entry = await store!.get(name, ctx);
              rows.push(`${name} · ${entry.scenario.steps.length} steps · ${sites(entry.scenario).join(", ")} · ${entry.trusted ? "trusted in this session" : "not trusted"}`);
            }
            return { ok: true, text: bounded(deps.maskOutput(rows.join("\n") || "No saved scenarios. Use /scenario save <project-file.json>.")) };
          }
          const entry = await store!.get(command.value, ctx);
          browserOnly(entry.scenario);
          const omitView = entry.scenario.steps.some(step => step.kind === "text" || step.kind === "value");
          checkText(entry.scenario);
          if (command.verb === "export") {
            return exportScenario(entry, command.path, ctx, deps, ui, () => active(ctx));
          }
          if (command.verb === "trust") {
            await store!.trust(command.value, ctx);
            return { ok: true, text: deps.maskOutput(`Trusted ${command.value} · ${entry.hash} for this session. Every action still needs its live browser approval.`) };
          }
          if (!deps.browserEnabled()) throw Error("The browser is disabled. Enable browser access before replay, then retry.");
          const checkChoices = (parameter: ScenarioParameterPrompt) => {
            if (parameter.type === "enum" && parameter.values.some(value => deps.maskOutput(value) !== value))
              throw new ScenarioParameterError("confidential");
          };
          entry.scenario.params.forEach(checkChoices);
          const backend = deps.backend(), policy = deps.policy();
          if (!backend.scenarioReplayAllowed() || policy.userProfile) throw Error("Replay requires the agent-owned browser. Choose the agent browser and retry.");
          const checks = entry.scenario.steps.flatMap((step, i) => step.kind === "value"
            ? ["\n" + (i + 1) + ". value " + step.target.role + " " + JSON.stringify(step.target.name)] : step.kind === "text"
            ? ["\n" + (i + 1) + ". text " + JSON.stringify(step.text)] : step.kind === "check"
            ? ["\n" + (i + 1) + ". check " + step.target.role + " " + JSON.stringify(step.target.name) + " " + step.state] : []).join("");
          ui.present(deps.maskOutput(`${command.value} · ${entry.hash}\n${entry.scenario.steps.length} steps${checks}\nProject: ${ctx.workingDir}\nSites: ${sites(entry.scenario).join(", ")}\nContent trust does not approve subsequent actions.`));
          if (!entry.trusted) await store!.trust(command.value, ctx);
          active(ctx); replaying = true;
          const result = await withExplicitBrowserApprovals(() => createScenarioReplay({ maskOutput: deps.maskOutput, store: store!, backend, policy, dangerous: deps.approval, checkRead: deps.checkRead,
            dispatchGuard: deps.dispatchGuard, onDispatch: deps.onDispatch, onUntrustedOutput: deps.onUntrustedOutput,
            ...(deps.knownSecrets ? { knownSecrets: deps.knownSecrets } : {}),
            requestParameter: (parameter, signal) => {
              checkChoices(parameter);
              return ui.requestParameter({ ...parameter, name: deps.maskOutput(parameter.name) }, signal, deps.maskOutput);
            },
          }).run(command.value, ctx));
          if (omitView) return { ok: true, text: bounded(deps.maskOutput(result.checks?.join("\n") ?? "")), untrusted: true as const };
          return { ok: true, text: bounded(deps.maskOutput(`${result.completed} steps completed · ${result.hash}\n${result.checks?.map(line => line + "\n").join("") ?? ""}[Untrusted page view]\n${result.text}`)), untrusted: true as const };
        });
      } catch (error) {
        // Replay errors can contain arbitrary page/parameter values. Never echo them.
        if (replaying && error instanceof BrowserShutdownUncertainError)
          return { ok: false, text: deps.maskOutput("Browser exit unconfirmed. Ask the human to check the agent browser, then retry. No step was retried automatically.") };
        if (error instanceof ScenarioParameterError || (replaying && error instanceof ScenarioCheckError))
          return { ok: false, text: error.message };
        const replayReason = ctx.signal.aborted || error instanceof Error && error.message === "Scenario replay cancelled or time limit exceeded."
          ? "Replay cancelled or its time limit expired." : "Replay stopped because the next step could not be verified or completed.";
        const message = replaying ? `${replayReason} An action may be partially complete. Ask the human to review the scenario and live page before trying again; no step was retried automatically.`
          : error instanceof Error && /^(Scenarios require|Choose an ordinary|Screen steps|The browser is disabled|Replay requires)/.test(error.message) ? error.message
          : "Scenario operation stopped. Ask the human to review the file, content trust, scope and approvals, then retry. Preserve any corrupt archive and move it to a separate backup with human approval.";
        return { ok: false, text: deps.maskOutput(message) };
      }
    },
  };
}

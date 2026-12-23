import { BrowserShutdownUncertainError } from "./windows-chrome-job.js";
import { withApprovalPresentation } from "../../approval/approval-presentation.js";
import { createLinuxScreenAdapter, type LinuxScreenDependencies } from "../os/screen/screen-linux-adapter.js";
import { captureLinuxAtspi } from "../os/screen/screen-linux-atspi.js";
import { withPrivateBrowserInput } from "./browser-private-input.js";
/** #1691/#1680 sw4: host-only browser/Linux accessibility replay; never registered or checkpointed. */
import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../../error-reporting/secret-detector.js";
import type { DangerousToolOptions } from "../../approval/dangerous-tool.js";
import { ToolRegistry, type ToolContext, type ToolRegistryOptions } from "../tool-registry.js";
import type { ReadTargetCheck } from "../read-scope/confine-reads.js";
import type { CompressedToolResult } from "../../compressor/result-compressor.js";
import { buildBrowserTools } from "./index.js";
import type { BrowserBackend } from "./browser-backend.js";
import type { BrowserDomainPolicy } from "./browser-domain-policy.js";
import { ScenarioReplaySecretLimitError, type PlaywrightBackend } from "./playwright-backend.js";
import { checkScenarioValue, checkScenarioText, checkScenarioState, ScenarioCheckError } from "./scenario-check.js";
import { classifyBrowserAction } from "./classify-browser-action.js";
import type { createScenarioStore } from "./scenario-store.js";
import { acceptsScenarioValue, ScenarioParameterError, type ScenarioParameter, type ScenarioParameterPrompt, type ScenarioTarget } from "./scenario-contract.js";
import { currentBrowserScope, runInBrowserScope } from "./browser-run-scope.js";

export const SCENARIO_REPLAY_LIMITS = Object.freeze({ steps: 200, totalMs: 60000, outputBytes: 16384, targetRefs: 500, parameterInputMs: 300000 });
export interface ScenarioReplayDependencies {
  /** Runtime's complete live credential masking catalog, in addition to replay-local values. */
  maskOutput?: (text: string) => string;
  knownSecrets?: () => readonly KnownSecret[];
  store: ReturnType<typeof createScenarioStore>;
  /** Explicit host option; read-only Linux snapshots of the live host-selected window. */
  screenLinux?: Omit<LinuxScreenDependencies, "approval">;
  backend: PlaywrightBackend;
  dangerous: DangerousToolOptions;
  policy: BrowserDomainPolicy;
  /** The runtime's live read/input boundary, not a permissive replacement. */
  checkRead: ReadTargetCheck;
  /** The runtime's live folder egress guard. Required even for loopback pages. */
  dispatchGuard: NonNullable<ToolRegistryOptions["dispatchGuard"]>;
  /** Runtime read-taint observer, without trace or argument persistence. */
  onDispatch: NonNullable<ToolRegistryOptions["onDispatch"]>;
  onUntrustedOutput: NonNullable<ToolRegistryOptions["onUntrustedOutput"]>;
  /** Trusted host input UI; must not log, checkpoint or remember the answer. */
  /** Optional tighter host budget; never more than the fixed 60-second ceiling. */
  totalMs?: number;
  /** Separate human-input ceiling; excluded from the execution budget. */
  parameterInputMs?: number;
  requestParameter: (parameter: ScenarioParameterPrompt, signal: AbortSignal) => Promise<string | null>;
}
class ReplayRefusal extends Error {}
const refusal = () => new ReplayRefusal("Scenario replay refused; screen steps, uploads, downloads and screenshots are unsupported.");
const checked = (result: CompressedToolResult) => { if (result.status !== "ok") throw refusal(); return result; };
function pageText(result: CompressedToolResult): string {
  const world = result.details.worldSnapshot as { text?: unknown } | undefined;
  if (typeof world?.text !== "string") throw refusal(); return world.text;
}
function bounded(text: string): string {
  // Whole lines only: never emit a cut path, quote or secret marker.
  const lines: string[] = []; let bytes = 0;
  for (const line of text.split("\n")) {
    const size = Buffer.byteLength(line) + 1;
    if (bytes + size > SCENARIO_REPLAY_LIMITS.outputBytes - 32) { lines.push("[scenario output truncated]"); break; }
    lines.push(line); bytes += size;
  }
  return lines.join("\n");
}

export function createScenarioReplay(deps: ScenarioReplayDependencies) {
  const hostSecrets = () => [...knownSecretsFromEnv(), ...(deps.knownSecrets?.() ?? [])];
  if (!deps.store || !deps.backend || deps.dangerous?.approvalRequired !== true || !deps.dangerous.approvals ||
      [deps.checkRead, deps.dispatchGuard, deps.onDispatch, deps.onUntrustedOutput, deps.requestParameter].some(fn => typeof fn !== "function")) throw refusal();
  const totalMs = deps.totalMs ?? SCENARIO_REPLAY_LIMITS.totalMs;
  if (!Number.isSafeInteger(totalMs) || totalMs <= 0 || totalMs > SCENARIO_REPLAY_LIMITS.totalMs) throw refusal();
  const parameterInputMs = deps.parameterInputMs ?? SCENARIO_REPLAY_LIMITS.parameterInputMs;
  if (!Number.isSafeInteger(parameterInputMs) || parameterInputMs <= 0 || parameterInputMs > SCENARIO_REPLAY_LIMITS.parameterInputMs) throw refusal();
  let running = false;
  return { async run(name: string, context: ToolContext) {
    if (running) throw Error("Scenario replay is already running.");
    context.signal.throwIfAborted(); running = true;
    const controller = new AbortController();
    let replay: PlaywrightBackend | undefined;
    const stop = () => { controller.abort(); void replay?.shutdown().catch(() => undefined); };
    context.signal.addEventListener("abort", stop, { once: true });
    let remaining = totalMs, started = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(stop, remaining);
    const pause = () => { clearTimeout(timer); timer = undefined; remaining -= performance.now() - started; };
    const resume = () => { started = performance.now(); timer = setTimeout(stop, Math.max(0, remaining)); };
    let humanWaits = 0;
    const beginHumanWait = () => {
      if (humanWaits++ === 0) pause(); const inputTimer = setTimeout(stop, parameterInputMs); let active = true;
      return () => { if (active) { active = false; clearTimeout(inputTimer); if (--humanWaits === 0) resume(); } };
    };
    const ctx = { ...context, signal: controller.signal, incognito: true };
    let privateTypeArgs: Record<string, unknown> | undefined;
    // This private registry has no beforeInvoke, spill, state effects, trace or
    // memory consumer. All returned parameter values are transient and masked.
    const registry = new ToolRegistry({ onDispatch: deps.onDispatch, dispatchGuard: deps.dispatchGuard, onUntrustedOutput: deps.onUntrustedOutput,
      knownSecrets: () => [...hostSecrets(), ...(replay?.scenarioReplaySecrets() ?? [])] });
    const backend = new Proxy({} as PlaywrightBackend, { get(_target, key) {
      const template = Reflect.get(deps.backend, key, deps.backend);
      if (typeof template !== "function") return template;
      return async (...args: unknown[]) => {
        controller.signal.throwIfAborted();
        const target = replay; if (!target) throw refusal();
        const result: unknown = await Reflect.get(target, key, target).apply(target, args);
        controller.signal.throwIfAborted(); return result;
      };
    } }) as BrowserBackend;
    const allowed = new Set(["browser.navigate", "browser.search", "browser.click", "browser.type", "browser.act", "browser.read_aria"]);
    for (const tool of buildBrowserTools(backend, deps.dangerous, deps.policy)) if (allowed.has(tool.name)) registry.register({ ...tool, run: async (args, call) => {
      controller.signal.throwIfAborted();
      const refused = await deps.checkRead(tool.name, args, call);
      controller.signal.throwIfAborted(); if (refused) return refused;
      return tool.run(tool.name === "browser.type" && privateTypeArgs ? privateTypeArgs : args, call);
    } });
    try {
      return await withApprovalPresentation({ captureMask: () => {
        const secrets = [...hostSecrets(), ...(replay?.scenarioReplaySecrets() ?? [])];
        return text => maskSecrets(text, secrets);
      }, beginWait: beginHumanWait }, () => runInBrowserScope(currentBrowserScope() ?? { sessionId: ctx.sessionId, attended: false }, async () => {
        let initial: Awaited<ReturnType<typeof deps.store.get>>;
        try { initial = await deps.store.get(name, context); } catch { throw refusal(); }
        if (!initial.trusted) throw new ReplayRefusal("Scenario content needs a fresh trust approval.");
        if (initial.scenario.steps.length > SCENARIO_REPLAY_LIMITS.steps) throw refusal();
        const hasScreen = initial.scenario.steps.some(step => step.kind === "screen");
        if (hasScreen && initial.scenario.steps.some(step => step.kind === "check")) throw new ReplayRefusal("check is unavailable in screen replay.");
        const hasText = initial.scenario.steps.some(step => step.kind === "text");
        if (hasScreen && hasText) throw new ReplayRefusal("text is unavailable in screen replay.");
        const hasValue = initial.scenario.steps.some(step => step.kind === "value");
        if (hasScreen && hasValue) throw new ReplayRefusal("value is unavailable in screen replay.");
        const checkLiterals = () => {
          if (initial.scenario.steps.some(step => step.kind === "value" && step.value !== undefined &&
            (maskSecrets(step.value, hostSecrets()) !== step.value || deps.maskOutput && deps.maskOutput(step.value) !== step.value)))
            throw new ScenarioParameterError("private-value");
          if (initial.scenario.steps.some(step => step.kind === "text" && maskSecrets(step.text, hostSecrets()) !== step.text))
            throw new ScenarioParameterError("confidential");
        };
        if (hasText || hasValue) checkLiterals();
        const hasBrowser = !hasScreen || initial.scenario.steps.some(step => step.kind !== "screen");
        if (hasBrowser && (!deps.backend.scenarioReplayAllowed() || deps.policy.userProfile)) throw new ReplayRefusal("Scenario replay requires the agent-owned browser.");
        if (hasScreen && deps.screenLinux?.enabled !== true) throw new ReplayRefusal("Screen replay is disabled; enable the host Linux screen option explicitly.");
        if (hasScreen && (deps.screenLinux?.platform?.() ?? process.platform) !== "linux") throw new ReplayRefusal("Screen replay is supported only on Linux with AT-SPI.");
        const ask = async (parameter: ScenarioParameter): Promise<string> => {
          const finishWait = beginHumanWait();
          try {
            for (let attempt = 0; attempt < 3; attempt++) {
              const signal = controller.signal;
              const answer = await new Promise<string | null>((resolve, reject) => {
                const abort = () => reject(refusal());
                signal.addEventListener("abort", abort, { once: true });
                Promise.resolve().then(() => {
                  signal.throwIfAborted();
                  return deps.requestParameter(attempt ? { ...parameter, invalid: true } : parameter, signal);
                }).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
              });
              signal.throwIfAborted();
              if (answer === null) throw new ScenarioParameterError("cancelled");
              if (acceptsScenarioValue(parameter, answer)) return answer;
            }
            throw new ScenarioParameterError("invalid");
          } finally { finishWait(); }
        };
        // One answer per typed occurrence. Even the last answer must be valid
        // before any earlier step can navigate, dispatch or create a page.
        const answers = new Map<number, string>();
        // Bind a verification to the latest type occurrence of this parameter.
        // Keep independent prompts for repeated type steps.
        const lastType = new Map<string, number>();
        const privateTypes = new Set<number>();
        const parameters = new Map(initial.scenario.params.map(p => [p.name, p]));
        for (const [index, step] of initial.scenario.steps.entries()) {
          if ((step.kind !== "type" && step.kind !== "value") || !step.param) continue;
          const parameter = parameters.get(step.param);
          if (!parameter) throw refusal();
          if (step.kind === "value") {
            if (!parameter.type || parameter.secret) throw refusal();
            const source = lastType.get(step.param);
            if (source !== undefined) {
              privateTypes.add(source);
              answers.set(index, answers.get(source)!);
              continue;
            }
          } else lastType.set(step.param, index);
          if (parameter.type) answers.set(index, await ask(parameter));
        }
        if (hasText || hasValue) checkLiterals();
        if (hasBrowser) replay = await deps.backend.createScenarioReplaySession(controller.signal);
        controller.signal.throwIfAborted();
        const downloadStart = replay?.scenarioReplayDownloadAttempts();
        const verifyDownloads = () => { if (replay && replay.scenarioReplayDownloadAttempts() !== downloadStart) throw new ReplayRefusal("Scenario download refused; downloads are unsupported."); };
        const verify = async () => {
          controller.signal.throwIfAborted(); verifyDownloads();
          let current: typeof initial; try { current = await deps.store.get(name, context); } catch { throw refusal(); }
          controller.signal.throwIfAborted();
          if (!current.trusted || current.hash !== initial.hash) throw new ReplayRefusal("Scenario content changed; a fresh trust approval is required.");
        };
        let screenText = "";
        if (hasScreen) registry.register({ name: "screen.elements", description: "Read the host-selected Linux accessibility window", readonly: true,
          untrustedOutput: "Linux accessibility window",
          async run(_args, call) {
            await verify();
            const option = deps.screenLinux;
            if (option?.enabled !== true) throw new ReplayRefusal("Screen replay is disabled.");
            const adapter = createLinuxScreenAdapter({ ...option, approval: deps.dangerous, capture: async (target, signal) => {
              // Consent is for the same trusted bytes: an edit while the human
              // answers must not reach AT-SPI, even if the target is unchanged.
              await verify(); return (option.capture ?? captureLinuxAtspi)(target, signal);
            } });
            let result: Awaited<ReturnType<typeof adapter.snapshot>>;
            try { result = await adapter.snapshot(call); }
            catch { await verify(); throw new ReplayRefusal("Linux screen replay refused; verify the selected window, AT-SPI and explicit screen_capture approval."); }
            await verify();
            const text = JSON.stringify(result, null, 2);
            return { tool: "screen.elements", status: "ok", summary: text, details: { worldSnapshot: { text } }, truncated: result.truncated };
          } });
        const invoke = async (tool: string, args: Record<string, unknown>, sensitive = false) => {
          await verify(); if (ctx.toolFilter && !ctx.toolFilter(tool)) throw refusal();
          const publicArgs = sensitive ? { ...args, text: "[redacted:scenario-parameter]" } : args;
          privateTypeArgs = sensitive ? args : undefined;
          try { const result = checked(await withPrivateBrowserInput(sensitive, () => registry.invoke(tool, publicArgs, ctx))); verifyDownloads(); return result; }
          finally { privateTypeArgs = undefined; }
        };
        const resolveTarget = async (target: ScenarioTarget): Promise<string> => {
          const text = pageText(await invoke("browser.read_aria", { mode: "full" }));
          const refs = [...text.matchAll(/\[ref=([A-Za-z0-9]+)\]/g)].map(match => match[1]!);
          if (refs.length > SCENARIO_REPLAY_LIMITS.targetRefs) throw refusal();
          const matches: string[] = [];
          for (const ref of refs) {
            const description = await backend.describeRef(ref);
            const line = text.split("\n").find(value => value.includes(`[ref=${ref}]`)) ?? "";
            // The ARIA snapshot owns the implicit role; describeRef only has
            // explicit roles. Exact names and a unique target are mandatory.
            const role = /- ([a-zA-Z]+)(?: |\[|:|$)/.exec(line)?.[1];
            if (description?.name === target.name && (description.role ?? role) === target.role) matches.push(ref);
          }
          if (matches.length !== 1) throw Error("Scenario target is missing or ambiguous; refresh the scenario.");
          return matches[0]!;
        };
        const checks: string[] = [];
        let completed = 0, acted = false;
        for (const step of initial.scenario.steps) {
          await verify();
          // file://localhost is admitted only by the existing native file URL,
          // read-scope/input and browser_nonweb checks. No independent grant.
          switch (step.kind) {
            case "value":
            case "text":
            case "check": {
              const metadata = async () => {
                const result = await invoke("browser.read_aria", { mode: "full" });
                return { url: String(result.details.url) };
              };
              const answer = step.kind === "value" ? step.value ?? answers.get(completed) : undefined;
              if (step.kind === "value" && answer === undefined) throw refusal();
              answers.delete(completed);
              const check = step.kind === "value"
                ? checkScenarioValue(step, answer!, completed + 1, controller.signal, verify, metadata,
                  (url, expected) => replay!.scenarioValueState(step.target, expected, url))
                : step.kind === "text"
                ? checkScenarioText(step, completed + 1, controller.signal, verify, metadata,
                  (url, expected) => replay!.scenarioTextState(expected, url))
                : checkScenarioState(step, completed + 1, controller.signal, SCENARIO_REPLAY_LIMITS.targetRefs, verify, async () => {
                    const result = await invoke("browser.read_aria", { mode: "full" });
                    return { text: pageText(result), url: String(result.details.url) };
                  }, (url, explicit) => explicit
                    ? replay!.scenarioCheckedState(step.target.role, step.target.name, url, explicit)
                    : replay!.scenarioCheckedState(step.target.role, step.target.name, url));
              await check.catch(error => {
                if (acted && error instanceof ScenarioCheckError) error.message += ". Attenzione, un'azione potrebbe essere già stata completata in parte.";
                throw error;
              });
              checks.push("passo " + (completed + 1) + ": verifica superata");
              break;
            }
            case "screen": screenText = pageText(await invoke("screen.elements", {})); break;
            case "navigate": await invoke("browser.navigate", { url: step.url }); break;
            case "search": await invoke("browser.search", { query: step.query, engine: step.engine }); break;
            case "click": await invoke("browser.click", { ref: await resolveTarget(step.target), button: step.button, modifiers: step.modifiers }); break;
            case "type": {
              const ref = await resolveTarget(step.target); let text = step.text;
              let sensitive = classifyBrowserAction(step.pressEnter ? "type_enter" : "type", await backend.describeRef(ref)).category === "browser_secret";
              if (step.param !== undefined) {
                const parameter = parameters.get(step.param);
                if (!parameter) throw refusal();
                sensitive ||= parameter.secret || privateTypes.has(completed);
                text = parameter.type ? answers.get(completed) : await ask(parameter);
                if (text === undefined) throw refusal();
                answers.delete(completed);
              }
              if (sensitive && text) { replay!.retainScenarioSecret(text); }
              await invoke("browser.type", { ref, text, pressEnter: step.pressEnter, clearFirst: step.clearFirst }, sensitive); break;
            }
            case "act": await invoke("browser.act", { ...step.action, ...(step.target ? { ref: await resolveTarget(step.target) } : {}) }); break;
            default: throw refusal();
          }
          if (step.kind === "click" || step.kind === "type" || step.kind === "act") acted = true;
          controller.signal.throwIfAborted(); completed++;
        }
        const text = hasText || hasValue ? "" : initial.scenario.steps.at(-1)?.kind === "screen" || !replay ? screenText : pageText(await invoke("browser.read_aria", { mode: "full" }));
        return Object.freeze({ completed, ...(checks.length ? { checks } : {}), hash: initial.hash, text: bounded(maskSecrets(text, [...hostSecrets(), ...(replay?.scenarioReplaySecrets() ?? [])])), untrusted: true as const });
      }));
    } catch (error) { if (controller.signal.aborted) throw new ReplayRefusal("Scenario replay cancelled or time limit exceeded."); if (error instanceof BrowserShutdownUncertainError || error instanceof ScenarioParameterError || error instanceof ScenarioCheckError || error instanceof ReplayRefusal) throw error; if (error instanceof ScenarioReplaySecretLimitError) throw new ReplayRefusal(error.message); throw refusal(); }
    finally {
      clearTimeout(timer); context.signal.removeEventListener("abort", stop);
      await replay?.shutdown().catch(() => undefined);
      privateTypeArgs = undefined; running = false;
    }
  } };
}

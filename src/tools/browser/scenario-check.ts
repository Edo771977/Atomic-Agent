import { parseAriaNode } from "./compact-aria.js";
import { DEFAULT_WAIT_TIMEOUT_MS } from "./page-action-args.js";
import type { ScenarioStep } from "./scenario-contract.js";

type Check = Extract<ScenarioStep, { kind: "check" }>;
// Only fixed strings and contract enums cross the replay refusal boundary.
export class ScenarioCheckError extends Error {
  constructor(number: number, reason: "missing" | "unknown" | Check["state"]) {
    super("passo " + number + ": " + (reason === "missing" ? "bersaglio mancante o ambiguo" :
      reason === "unknown" ? "non verificabile, chiedi all’umano" : "verifica fallita (atteso " + reason + ")"));
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

// A slow browser read must not consume the rest of the replay budget.
// On timeout the caller stops replay and closes the isolated context.
class ReadDeadline extends Error {}
async function boundedRead<T>(read: () => Promise<T>, signal: AbortSignal, end: number): Promise<T> {
  signal.throwIfAborted();
  const remaining = end - performance.now();
  if (remaining <= 0) throw new ReadDeadline();
  return new Promise<T>((resolve, reject) => {
    const clean = () => { clearTimeout(timer); signal.removeEventListener("abort", stop); };
    const stop = () => { clean(); reject(new ReadDeadline()); };
    const timer = setTimeout(stop, remaining);
    signal.addEventListener("abort", stop, { once: true });
    Promise.resolve().then(read).then(resolve, reject).finally(clean);
  });
}

export async function checkScenarioState(step: Check, number: number, signal: AbortSignal, maxRefs: number,
  verify: () => Promise<void>, read: () => Promise<{ text: string; url: string }>,
  lookup: (url: string, explicit?: string) => Promise<string | undefined>): Promise<void> {
  const end = performance.now() + (step.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS);
  let last: string | undefined, interval = 100;
  for (;;) {
    await verify();
    let state: string | undefined;
    try {
      const { text, url } = await boundedRead(read, signal, end);
      if (!text || /^… \[truncated/m.test(text)) throw new ScenarioCheckError(number, "unknown");
      const nodes = text.split("\n").map(parseAriaNode);
      if (!nodes.some(Boolean) && !text.startsWith("url: ")) throw new ScenarioCheckError(number, "unknown");
      if (nodes.filter(node => node?.ref).length > maxRefs) throw new ScenarioCheckError(number, "unknown");
      const matches = nodes.filter(node => node?.role === step.target.role && (node.name ?? "") === step.target.name);
      if (matches.length > 1) throw new ScenarioCheckError(number, "missing");
      const node = matches[0];
      if (!node) state = "missing";
      else {
        if (!node.ref) throw new ScenarioCheckError(number, "unknown");
        const flags = node.flags.filter(flag => /^checked(?:=|$)/.test(flag));
        const explicit = flags[0] === "checked" || flags[0] === "checked=true" ? "checked" :
          flags[0] === "checked=false" ? "unchecked" : flags[0] === "checked=mixed" ? "mixed" : undefined;
        if (flags.length > 1 || (flags.length && !explicit)) throw new ScenarioCheckError(number, "unknown");
        await verify();
        state = await boundedRead(() => lookup(url, explicit), signal, end);
      }
    } catch (error) {
      await verify();
      if (error instanceof ReadDeadline && last) break;
      throw error instanceof ScenarioCheckError ? error : new ScenarioCheckError(number, "unknown");
    }
    await verify();
    if (!state) throw new ScenarioCheckError(number, "unknown");
    if (state === "ambiguous") throw new ScenarioCheckError(number, "missing");
    last = state;
    const remaining = end - performance.now();
    if (state === step.state && remaining >= 0) return;
    if (remaining <= 0) break;
    await pause(Math.min(interval, remaining), signal);
    interval = Math.min(500, interval + 100);
    await verify();
    if (performance.now() >= end) break;
  }
  throw new ScenarioCheckError(number, last === "missing" ? "missing" : step.state);
}

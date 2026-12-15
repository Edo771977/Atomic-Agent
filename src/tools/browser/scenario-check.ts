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
  fallback: (url: string) => Promise<string | undefined>): Promise<void> {
  const end = performance.now() + (step.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS);
  let observed = false;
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
      if (matches.length !== 1) throw new ScenarioCheckError(number, "missing");
      const node = matches[0]!;
      if (!node.ref) throw new ScenarioCheckError(number, "unknown");
      const flags = node.flags.filter(flag => /^checked(?:=|$)/.test(flag));
      if (!flags.length) {
        await verify();
        state = await boundedRead(() => fallback(url), signal, end);
      } else if (flags.length === 1) {
        state = flags[0] === "checked" || flags[0] === "checked=true" ? "checked" :
          flags[0] === "checked=false" ? "unchecked" : flags[0] === "checked=mixed" ? "mixed" : undefined;
      }
    } catch (error) {
      await verify();
      if (error instanceof ReadDeadline && observed) break;
      throw error instanceof ScenarioCheckError ? error : new ScenarioCheckError(number, "unknown");
    }
    await verify();
    if (!state) throw new ScenarioCheckError(number, "unknown");
    observed = true;
    const remaining = end - performance.now();
    if (state === step.state && remaining >= 0) return;
    if (remaining <= 0) break;
    await pause(Math.min(100, remaining), signal);
    await verify();
    if (performance.now() >= end) break;
  }
  throw new ScenarioCheckError(number, step.state);
}

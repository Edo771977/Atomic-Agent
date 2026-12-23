import { AsyncLocalStorage } from "node:async_hooks";
import { parseAriaNode } from "./compact-aria.js";
import { DEFAULT_WAIT_TIMEOUT_MS } from "./page-action-args.js";
import type { ScenarioStep } from "./scenario-contract.js";

type Check = Extract<ScenarioStep, { kind: "check" }>;
// Only fixed strings and contract enums cross the replay refusal boundary.
export class ScenarioCheckError extends Error {
  constructor(number: number, reason: "fieldMissing" | "excluded" | "different" | "ambiguous" | "absent" | "duplicate" | "missing" | "bridge" | "late" | "unknown" | Check["state"]) {
    super("passo " + number + ": " + (reason === "excluded" ? "campo non verificabile" :
      reason === "fieldMissing" ? "campo non trovato" :
      reason === "different" ? "valore del campo diverso da quello atteso" :
      reason === "ambiguous" ? "ambiguo" :
      reason === "absent" ? "testo atteso non trovato" :
      reason === "duplicate" ? "testo ambiguo o presente in un frame" :
      reason === "missing" ? "bersaglio mancante o ambiguo" :
      reason === "bridge" ? "non verificabile, collegamento interno al browser non disponibile, chiedi all’umano" :
      reason === "late" ? "verifica non completata entro il tempo previsto, chiedi all’umano" :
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

// Bind the guarded ARIA snapshot and its AX lookup to one poll, without
// exposing CDP identifiers through tool arguments or results.
interface Poll { textOnly?: boolean; frames?: string; page?: object; isolatedFrame?: boolean; bridgeMissing?: boolean }
const reads = new AsyncLocalStorage<{ poll: Poll; signal: AbortSignal }>();
export const currentScenarioRead = () => reads.getStore();
async function boundedRead<T>(poll: Poll, read: () => Promise<T>, signal: AbortSignal, end: number): Promise<T> {
  signal.throwIfAborted();
  const remaining = end - performance.now();
  if (remaining <= 0) throw new ReadDeadline();
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController();
    const clean = () => { clearTimeout(timer); signal.removeEventListener("abort", stop); };
    const stop = () => { controller.abort(); clean(); reject(new ReadDeadline()); };
    const timer = setTimeout(stop, remaining);
    signal.addEventListener("abort", stop, { once: true });
    Promise.resolve().then(() => reads.run({ poll, signal: controller.signal }, read)).then(resolve, reject).finally(clean);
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
    const poll: Poll = {};
    try {
      const { text, url } = await boundedRead(poll, read, signal, end);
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
        state = await boundedRead(poll, () => lookup(url, explicit), signal, end);
      }
    } catch (error) {
      await verify();
      if (poll.bridgeMissing) throw new ScenarioCheckError(number, "bridge");
      // A previous contrary value cannot establish uniqueness if a
      // separate frame session never completed this poll.
      if (error instanceof ReadDeadline && last && !poll.isolatedFrame) break;
      throw error instanceof ScenarioCheckError ? error : new ScenarioCheckError(number, "unknown");
    }
    await verify();
    if (!state) throw new ScenarioCheckError(number, poll.bridgeMissing ? "bridge" : "unknown");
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
  throw new ScenarioCheckError(number, last === step.state ? "late" : last === "missing" ? "missing" : step.state);
}

export type TextState = "present" | "absent" | "ambiguous";
export const normalizeScenarioText = (text: string) => text.normalize("NFC").trim().replace(/\s+/gu, " ");

export async function checkScenarioText(step: Extract<ScenarioStep, { kind: "text" }>, number: number,
  signal: AbortSignal, verify: () => Promise<void>, read: () => Promise<{ url: string }>,
  lookup: (url: string, expected: string) => Promise<TextState | undefined>): Promise<void> {
  const expected = normalizeScenarioText(step.text);
  return pollScenario(step, number, signal, verify, read, url => lookup(url, expected));
}

export type ValueState = "fieldMissing" | "unreadable" | "present" | "different" | "ambiguous" | "excluded";
type ValueStep = Extract<ScenarioStep, { kind: "value" }>;
export function checkScenarioValue(step: ValueStep, expected: string, number: number,
  signal: AbortSignal, verify: () => Promise<void>, read: () => Promise<{ url: string }>,
  lookup: (url: string, expected: string) => Promise<ValueState | undefined>) {
  return pollScenario(step, number, signal, verify, read, url => lookup(url, expected));
}

async function pollScenario(step: ValueStep | Extract<ScenarioStep, { kind: "text" }>, number: number,
  signal: AbortSignal, verify: () => Promise<void>, read: () => Promise<{ url: string }>,
  lookup: (url: string) => Promise<TextState | ValueState | undefined>): Promise<void> {
  const end = performance.now() + (step.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS);
  const mismatch = step.kind === "value" ? "different" : "absent";
  const unavailable = (poll: Poll) => poll.bridgeMissing && step.kind === "text" ? "bridge" : "unknown";
  let last: "late" | "fieldMissing" | "unknown" | typeof mismatch | undefined;
  for (let interval = 100; ; interval = Math.min(500, interval + 100)) {
    const poll: Poll = { textOnly: true };
    const guarded = async <T>(operation: () => Promise<T>) => {
      await verify();
      try {
        return await boundedRead(poll, operation, signal, end);
      } catch (error) {
        if (error instanceof ReadDeadline && last && !poll.isolatedFrame && !poll.bridgeMissing)
          throw new ScenarioCheckError(number, last);
        throw new ScenarioCheckError(number, unavailable(poll));
      } finally { await verify(); }
    };
    const { url } = await guarded(read);
    const state = await guarded(() => lookup(url));
    if (state === "excluded") throw new ScenarioCheckError(number, "excluded");
    if (state === "ambiguous") throw new ScenarioCheckError(number, step.kind === "value" ? "ambiguous" : "duplicate");
    if (!state) throw new ScenarioCheckError(number, unavailable(poll));
    const remaining = end - performance.now();
    if (state === "present" && remaining >= 0) return;
    last = state === "present" ? "late" : state === "unreadable" ? "unknown" : state === "fieldMissing" ? "fieldMissing" : mismatch;
    if (remaining > 0) await pause(Math.min(interval, Math.ceil(remaining)), signal);
    await verify();
    if (performance.now() >= end) throw new ScenarioCheckError(number, last);
  }
}

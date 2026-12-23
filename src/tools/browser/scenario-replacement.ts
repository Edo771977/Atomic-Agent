import { isDeepStrictEqual } from "node:util";
import type { ScenarioContract, ScenarioParameter, ScenarioStep } from "./scenario-contract.js";

// Only schema keys, closed vocabularies and validation bounds reach the prompt.
// Never interpolate page text, URLs, names, input literals or enum members.
function changes(a: object | undefined, b: object | undefined): string {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  return [...keys].filter(k => !isDeepStrictEqual(a && Reflect.get(a, k), b && Reflect.get(b, k))).sort().join(", ");
}
function step(s?: ScenarioStep) {
  if (!s) return "absent";
  const kind = s.kind === "act" ? s.action.action : s.kind;
  return kind + ("timeoutMs" in s ? " timeoutMs=" + s.timeoutMs : "") +
    (s.kind === "check" ? " " + s.state : "");
}
function parameter(p?: ScenarioParameter) {
  if (!p) return "absent";
  const { name: _name, secret, type, ...constraints } = p;
  const bounds = Object.entries(constraints).map(([k, v]) => k + "=" + (Array.isArray(v) ? v.length + " choices" : v));
  return [secret ? "secret [masked]" : "public", type ?? "untyped", ...bounds].join(" ");
}

export function replacementPreview(old: ScenarioContract, next: ScenarioContract, before: string, after: string) {
  const lines = ["Replace scenario " + next.name, "Old SHA-256 " + before, "New SHA-256 " + after];
  if (old.createdAt !== next.createdAt) lines.push("Creation date changed");
  function compare<T extends object>(label: string, left: T[], right: T[], describe: (value?: T) => string) {
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const a = left[i], b = right[i];
      if (!isDeepStrictEqual(a, b)) lines.push(label + " " + (i + 1) + " · " + describe(a) + " → " + describe(b) + " (" + changes(a, b) + ")");
    }
  }
  compare("Step", old.steps, next.steps, step);
  compare("Parameter", old.params, next.params, parameter);
  if (before === after) lines.push("Identical definition");
  lines.push("Saving clears content trust. Review the source for literal values.");
  return lines.join("\n");
}

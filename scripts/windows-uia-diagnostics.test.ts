import { expect, it } from "vitest";
import { diagnosticEnvironment, parseDiagnostic, summarizeRun } from "./windows-uia-diagnostics.mjs";

it("accepts finite phase diagnostics and rejects sensitive or unknown fields", () => {
  expect(parseDiagnostic('{"phase":"tree","elapsedMs":23,"reason":"none"}')).toEqual({ phase: "tree", elapsedMs: 23, reason: "none" });
  for (const raw of ['{"phase":"tree","elapsedMs":1,"reason":"none","value":"InertDiagSentinel71"}', '{"phase":"InertDiagSentinel71","elapsedMs":1,"reason":"none"}', '{"phase":"tree","elapsedMs":1,"reason":"InertDiagSentinel71"}', '{"phase":"tree","elapsedMs":-1,"reason":"none"}', 'malformed']) {
    expect(parseDiagnostic(raw)).toBeNull();
  }
});

it("reports timeout with last observed phase, duration and exit code only", () => {
  const result = summarizeRun([{ phase: "identity", elapsedMs: 4200, reason: "none" }], { code: 1, elapsedMs: 5012, refused: "timeout", bytes: 0 });
  expect(result).toEqual({ code: 1, elapsedMs: 5012, reason: "timeout", lastPhase: "identity", bytes: 0, events: [{ phase: "identity", elapsedMs: 4200, reason: "none" }] });
});

it("does not turn a nonzero exit, missing exit event or cancellation into success", () => {
  const events = [{ phase: "exit", elapsedMs: 20, reason: "none" }];
  expect(summarizeRun(events, { code: 1, elapsedMs: 25, bytes: 10 }).reason).toBe("helper-refused");
  expect(summarizeRun([], { code: 0, elapsedMs: 25, bytes: 10 }).reason).toBe("diagnostic-missing");
  expect(summarizeRun(events, { code: 0, elapsedMs: 25, refused: "cancelled", bytes: 10 }).reason).toBe("cancelled");
});

it("accepts an ordinary successful helper and preserves its complete timing trace", () => {
  const events = ["startup", "window", "identity", "tree", "serialization", "exit"].map((phase, elapsedMs) => ({ phase, elapsedMs, reason: "none" }));
  expect(summarizeRun(events, { code: 0, elapsedMs: 31, bytes: 120 }).reason).toBe("none");
  expect(summarizeRun(events, { code: 0, elapsedMs: 31, bytes: 120 }).events).toEqual(events);
});

it("keeps agent credentials out of the helper environment", () => {
  const environment = diagnosticEnvironment({ SystemRoot: "C:\\Windows", OPENAI_API_KEY: "InertDiagSentinel71", CUSTOM_SECRET: "InertDiagSentinel71" });
  expect(JSON.stringify(environment)).not.toContain("InertDiagSentinel71");
  expect(environment.PATH).toBe("C:\\Windows\\System32");
});

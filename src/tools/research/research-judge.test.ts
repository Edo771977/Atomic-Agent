import { describe, expect, it } from "vitest";
import { judgeContradictions, judgePrompt, MAX_JUDGED, readJudgement } from "./research-judge.js";
import type { Contradiction, VerifiedFinding } from "./research-types.js";

const finding = (claim: string, url: string): VerifiedFinding => ({ subQuestion: 0, claim, quote: claim, url, derived: [] });
const flag = (i: number): Contradiction => ({
  subQuestion: 0,
  unit: "staff",
  a: finding(`A has ${i} staff.`, `https://a${i}.example/`),
  b: finding(`B has ${i * 10} staff.`, `https://b${i}.example/`),
  values: [`${i} staff`, `${i * 10} staff`],
});
const signal = new AbortController().signal;

describe("readJudgement (ATO-2507)", () => {
  it("accepts the three verdicts and folds the note to one bounded line", () => {
    expect(readJudgement({ verdict: "conflict", note: " Same year,\n same county. " })).toEqual({ verdict: "conflict", note: "Same year, same county." });
    expect(readJudgement({ verdict: "unclear", note: "界".repeat(101) })?.note).toBe("");
    expect(readJudgement({ verdict: "different_measures" })).toEqual({ verdict: "different_measures", note: "" });
  });

  it("masks the complete note before normalizing or rendering it", () => {
    const literal = "fixture\n[private]";
    const masked = readJudgement({ verdict: "unclear", note: `Quoted ${literal} in the fixture.` },
      text => text.replace(literal, "[redacted]"));
    expect(masked?.note).toBe("Quoted [redacted] in the fixture.");
  });

  it("refuses anything else", () => {
    for (const bad of [undefined, null, "conflict", [], { verdict: "maybe", note: "" }, { note: "n" }]) {
      expect(readJudgement(bad)).toBeNull();
    }
  });

  it("frames both quotes as data in the prompt", () => {
    const prompt = judgePrompt({ question: "q", a: "qa", b: "qb" });
    expect(prompt).toMatch(/<<<UNTRUSTED QUOTE A [0-9a-f]{16}>>>\nqa\n/);
    expect(prompt).toMatch(/<<<UNTRUSTED QUOTE B [0-9a-f]{16}>>>\nqb\n/);
    expect(prompt).toContain("Do not say which source is right.");
  });
});

describe("judgeContradictions (ATO-2507)", () => {
  it("judges at most MAX_JUDGED pairs and keeps the remaining flags", async () => {
    let calls = 0;
    const flags = Array.from({ length: MAX_JUDGED + 2 }, (_, i) => flag(i + 1));
    const contradictions = await judgeContradictions({
      question: "q", contradictions: flags, signal,
      complete: async () => { calls++; return '{"verdict":"conflict","note":"same unit"}'; },
    });
    expect(calls).toBe(MAX_JUDGED);
    expect(contradictions.filter(c => c.judgement !== undefined)).toHaveLength(MAX_JUDGED);
    expect(contradictions.slice(MAX_JUDGED)).toEqual(flags.slice(MAX_JUDGED));
    expect(flags[0]?.judgement).toBeUndefined();
  });

  it.each(['invalid JSON', '{"verdict":"maybe"}', ' '.repeat(4097)])("keeps the existing flag for an invalid response", async value => {
    const flags = [flag(1)];
    await expect(judgeContradictions({ question: "q", contradictions: flags, signal, complete: async () => value })).resolves.toEqual(flags);
  });

  it("passes the exact abort reason through an in-flight call and starts no second call", async () => {
    const abort = new AbortController();
    const reason = new Error("cancel judge");
    let calls = 0;
    await expect(judgeContradictions({
      question: "q", contradictions: [flag(1), flag(2)], signal: abort.signal,
      complete: async () => { calls++; abort.abort(reason); return '{"verdict":"conflict"}'; },
    })).rejects.toBe(reason);
    expect(calls).toBe(1);
  });
});

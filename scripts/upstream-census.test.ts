import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const ledger = () => JSON.parse(readFileSync(new URL("../docs/reviews/upstream-import-2026-12-10-ledger.json", import.meta.url), "utf8"));
it("keeps all 355 inherited rows and records the 15 owner exclusions and the 340 remaining census rows", () => {
  const before = JSON.parse(readFileSync(new URL("../docs/reviews/upstream-import-2026-12-09-ledger.json", import.meta.url), "utf8"));
  const { entries, metadata } = ledger();
  expect(entries.map((e: any) => e.pr)).toEqual(before.map((e: any) => e.pr));
  expect(new Set(entries.map((e: any) => e.pr)).size).toBe(355);
  expect(entries.filter((e: any) => e.identity.category === "esclusa-475")).toHaveLength(15);
  expect(metadata.censused).toBe(340);
  for (const prior of before.filter((e: any) => e.ownerDecisionIssue === 475)) {
    expect(entries.find((e: any) => e.pr === prior.pr).state).toBe(prior.state);
  }
});
it("accounts for each category and area once and supplies a prerequisite for each blocked row", () => {
  const { entries, metadata } = ledger();
  const totals: Record<string, number> = {};
  const areas: Record<string, Record<string, number>> = {};
  for (const entry of entries) {
    const { category, area, reason } = entry.identity;
    if (category === "esclusa-475") continue;
    expect(reason.length).toBeGreaterThan(20);
    expect(["già-nel-fork", "dentro-tema-importabile", "dentro-tema-bloccata", "fuori-tema-proposta"]).toContain(category);
    totals[category] = (totals[category] ?? 0) + 1;
    const row = areas[area] ??= {};
    row[category] = (row[category] ?? 0) + 1;
  }
  expect(totals).toEqual(metadata.counts);
  expect(areas).toEqual(metadata.byArea);
  expect(Object.values(totals).reduce((a, b) => a + b, 0)).toBe(340);
});
it("records exactly 14 new nonmerge source commits on the pinned upstream and four functional PRs", () => {
  const { newSources, metadata } = ledger();
  expect(metadata.upstream).toBe("20efc58611c5ac31827acd0c250da9e239e68332");
  expect(newSources).toHaveLength(14);
  expect(new Set(newSources.map((s: any) => s.sha)).size).toBe(14);
  expect([...new Set(newSources.map((s: any) => s.upstreamPr))].sort()).toEqual([2302, 2304, 2305, 2306]);
  for (const source of newSources) {
    expect(source.sha).toMatch(/^[a-f0-9]{40}$/);
    expect(source.title).not.toMatch(/^Merge /);
    expect(source.ownerConfirmed).toBe(true);
    expect(source.category).toBe("esclusa-475");
    expect(source.ownerDecisionIssue).toBe(475);
    expect(source.ownerDecisionDate).toBe("2026-12-08");
  }
});
it("records decided exclusions and covers every remaining census row in the review table", () => {
  const { entries } = ledger();
  const review = readFileSync(new URL("../docs/reviews/upstream-import-2026-12-10-census.md", import.meta.url), "utf8");
  for (const entry of entries) {
    if (entry.identity.category === "esclusa-475") continue;
    expect(review).toContain("| #" + entry.pr + " | ");
    expect(entry.identity.category).not.toBe("fuori-tema-proposta");
  }
});

it("records only the three new inherited exclusions and keeps session hooks deferred by frozen persona consent", () => {
  const { entries, metadata } = ledger();
  for (const pr of [1600,1672,1926]) {
    const entry=entries.find((e: any)=>e.pr===pr);
    expect(entry.state).toMatch(/^Esclusa/);
    expect(entry.identity.category).toBe("esclusa-475");
    expect(entry.identity.ownerConfirmed).toBe(true);
    expect(entry.ownerDecisionIssue).toBe(475); expect(entry.ownerDecisionDate).toBe("2026-12-08");
  }
  expect(entries.find((e: any)=>e.pr===1855).state).toMatch(/Rinviata.*consenso persona congelato/);
  expect(metadata.excluded475).toBe(15);
});

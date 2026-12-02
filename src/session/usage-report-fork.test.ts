import { expect, it } from "vitest";
import { buildUsageReport, usageReportJson } from "./usage-report.js";
import { formatUsageReportText } from "./usage-report-format.js";
import type { UsageHistoryFile } from "./usage-history-types.js";

const estimated = { billing: "cloud" as const, calls: 1, inputTokens: 10, outputTokens: 5, cachedTokens: 0,
  usd: 0, pricedCalls: 0, unpricedCalls: 0, estimatedUsd: 0.3, estimatedCalls: 1 };
const file: UsageHistoryFile = { version: 2, days: { "2026-11-12": [
  { ...estimated, providerId: "cloud", model: "model" },
  { ...estimated, billing: "local", providerId: "local", model: "local", estimatedCalls: 0, estimatedUsd: 0 },
] }, projects: { "2026-11-12": [{ ...estimated, project: "-", label: "(no project)" }] } };
const flags = { models: true, projects: true, tools: true, sessions: true };

it("keeps estimated project spend separate and marks local comparison as counterfactual, with unknown legacy sessions", () => {
  const report = buildUsageReport(file, { days: 7, today: "2026-11-12" });
  expect(report.summary.total).toMatchObject({ usd: 0, estimatedUsd: 0.3 });
  expect(report.summary.sessions).toBeNull();
  expect(report.breakdown.projects[0]).toMatchObject({ usd: 0, estimatedUsd: 0.3 });
  const text = formatUsageReportText(report, flags);
  expect(text.slice(text.indexOf("Projects"))).toMatch(/Cloud cost\s+Estimated/);
  expect(text.slice(text.indexOf("Projects"))).toMatch(/n\/a\s+\$0.30/);
  expect(text).toContain("counterfactual");
  expect(usageReportJson(report, flags).savedByLocal).toMatchObject({ estimate: true, counterfactual: true });
});

it.each(["model https://private.invalid/secret", "x\u001b[0m", "x".repeat(1000)])("projects an unknown comparison label: %s", compare => {
  const report = buildUsageReport(file, { days: 7, today: "2026-11-12", compare });
  const output = JSON.stringify(report);
  expect(report.savedByLocal).toMatchObject({ status: "unknown", requested: "[hidden-id]" });
  expect(output).not.toContain(compare);
  expect(output.length).toBeLessThan(4000);
});

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { UsageHistoryStore, readUsageHistory, type UsageHistoryInput } from "./usage-history.js";
import { usageProjectRef } from "./usage-project-key.js";

// A checkout with fetch-depth=1 cannot load historical objects. The
// frozen-writer proof must run without invoking git in the test.
vi.mock("node:child_process", async original => ({ ...await original<typeof import("node:child_process")>(),
  execFileSync: vi.fn(() => { throw new Error("historical git objects unavailable"); }),
}));

const now = Date.UTC(2026, 10, 12, 12);
const call: UsageHistoryInput = { providerId: "cloud", modelId: "model", local: false, plan: false,
  usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, cachedTokens: 99 },
  price: { kind: "priced", usd: 0.3, source: "provider" } };
const fixture = () => join(mkdtempSync(join(tmpdir(), "usage-v2-")), "usage-history.json");

it("migrates valid v1 under the mutex and the actual frozen v1 writer cannot erase v2 sections", () => {
  const path = fixture();
  const row = { billing: "cloud", providerId: "cloud", model: "model", calls: 1, inputTokens: 10, outputTokens: 5,
    cachedTokens: 10, usd: 0.3, pricedCalls: 1, unpricedCalls: 0, estimatedUsd: 0.2, estimatedCalls: 1 };
  writeFileSync(path, JSON.stringify({ version: 1, days: { "2026-11-11": [row] } }));
  const options = { path, now: () => now, workingDirOf: () => "/private/secret-project" };
  const store = new UsageHistoryStore(options);
  expect(store.record({ ...call, sessionId: "ordinary-owner" })).toBe(true);
  expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(2);
  expect(store.recordTool("fs.read", false, "ordinary-owner")).toBe(true);
  const before = readFileSync(path, "utf8");
  expect(JSON.parse(before)).toMatchObject({ version: 2, tools: { "2026-11-12": { "fs.read": { calls: 1 } } } });
  expect(readUsageHistory(path).days["2026-11-11"]?.[0]).toMatchObject(row);
  expect(before).not.toContain("secret-project"); expect(before).not.toContain("ordinary-owner");

  // Exact shipped v1 writer, not a reconstruction of its version check. It
  // resolves unchanged fsync/mutex helpers through tsx beside this test.
  const oracle = join(dirname(fileURLToPath(import.meta.url)), `.usage-v1-${process.pid}.test.ts`);
  // Source commit 9fa55658ff4ea210effb7dbac5fb0a3baf7cd4ff,
  // blob a2ce23754615d9a2beda1a3053e01893a8ef0bf6, normalized LF.
  const frozen = readFileSync(new URL("./fixtures/usage-history-v1.ts.txt", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  expect(createHash("sha256").update(frozen).digest("hex")).toBe("d98c6f3852e834dbe6434ab6ce3b036076a1d7d314c0301f2a848d712aed97a7");
  try {
    writeFileSync(oracle, frozen);
    const script = `import { UsageHistoryStore } from ${JSON.stringify(pathToFileURL(oracle).href)};const s=new UsageHistoryStore({path:${JSON.stringify(path)},now:()=>${now}});if(s.record(${JSON.stringify(call)})!==false)throw new Error("old writer accepted v2");`;
    const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { encoding: "utf8", timeout: 15_000, windowsHide: true });
    expect(child.status, child.stderr).toBe(0);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(readFileSync(path, "utf8")).toBe(before);
  } finally { try { unlinkSync(oracle); } catch { /* not created */ } }
});

it("preserves unreadable shapes, malformed metadata, oversized sections and future formats", () => {
  const path = fixture();
  for (const text of ["{not json", JSON.stringify({ version: 3, days: {} }),
    JSON.stringify({ version: 2, days: {}, tools: { "2026-11-12": { "fs.read": { calls: 1, errors: 2 } } } }),
    JSON.stringify({ version: 2, days: {}, sessions: { "2026-11-12": Array.from({ length: 5001 }, (_, i) => String(i)) } })]) {
    writeFileSync(path, text);
    expect(new UsageHistoryStore({ path, now: () => now }).record(call)).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(text);
  }
});

it("refuses anonymous tool observations and bounds/projects tool names before persistence", () => {
  const path = fixture(); const options = { path, now: () => now, workingDirOf: () => "/private/project" };
  const store = new UsageHistoryStore(options);
  expect(store.recordTool("fs.read", false)).toBe(false);
  for (const name of ["reply", "finish", "x".repeat(300), "tool\u001b[0m"]) expect(store.recordTool(name, false, "owner")).toBe(false);
  expect(store.recordTool("tool https://private.invalid/secret", true, "owner")).toBe(true);
  expect(readFileSync(path, "utf8")).not.toContain("private");
  expect(store.read().tools?.["2026-11-12"]?.["[hidden-id]"]).toEqual({ calls: 1, errors: 1 });
});

it("bounds project inputs and preserves unprojected tool metadata instead of rewriting it", () => {
  expect(usageProjectRef("p".repeat(4097))).toEqual({ key: "-", label: "(no project)" });
  const path = fixture();
  const text = JSON.stringify({ version: 2, days: {}, tools: { "2026-11-12": {
    "tool https://private.invalid/secret": { calls: 1, errors: 0 },
  } } });
  writeFileSync(path, text);
  expect(readUsageHistory(path).tools).toBeUndefined();
  expect(new UsageHistoryStore({ path, now: () => now }).record(call)).toBe(false);
  expect(readFileSync(path, "utf8")).toBe(text);
});

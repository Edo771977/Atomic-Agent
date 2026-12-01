import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

import { readUsageHistory, UsageHistoryStore, type UsageHistoryInput } from "./usage-history.js";
import { formatUsageHistory, summarizeUsageHistory } from "./usage-history-report.js";

const now = Date.UTC(2026, 10, 12, 12);
const call: UsageHistoryInput = {
  providerId: "cloud", modelId: "model", local: false, plan: false,
  usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, cachedTokens: 50 },
  price: { kind: "priced", usd: 0.25, source: "catalog" },
};
const pathForTest = () => join(mkdtempSync(join(tmpdir(), "usage-fork-")), "usage-history.json");

describe("fork usage history boundaries", () => {
  it("keeps estimates separate from reported bills and clamps cache tokens", () => {
    const store = new UsageHistoryStore({ path: pathForTest(), now: () => now });
    store.record(call);
    store.record({ ...call, usage: { ...call.usage, costUsd: 0.7 }, price: { kind: "priced", usd: 0.7, source: "provider" } });
    const row = store.read().days["2026-11-12"]?.[0];
    expect(row).toMatchObject({ calls: 2, usd: 0.7, estimatedUsd: 0.25, estimatedCalls: 1, pricedCalls: 1, cachedTokens: 20 });
    const summary = summarizeUsageHistory(store.read(), { days: 7, today: "2026-11-12" });
    expect(summary.total).toMatchObject({ usd: 0.7, estimatedUsd: 0.25 });
    expect(formatUsageHistory(summary)).toContain("Estimated");
  });

  it("retains a reported cost even without tokens and on a purported local link", () => {
    const store = new UsageHistoryStore({ path: pathForTest(), now: () => now });
    store.record({ ...call, local: true, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0.8 }, price: { kind: "local" } });
    expect(store.read().days["2026-11-12"]?.[0]).toMatchObject({ billing: "cloud", calls: 1, usd: 0.8 });
  });

  it("keeps explicitly zero local and plan responses in their serving class", () => {
    const store = new UsageHistoryStore({ path: pathForTest(), now: () => now });
    store.record({ ...call, local: true, usage: { ...call.usage, costUsd: 0 }, price: { kind: "local" } });
    store.record({ ...call, plan: true, usage: { ...call.usage, costUsd: 0 }, price: { kind: "plan" } });
    expect(store.read().days["2026-11-12"]?.map(row => [row.billing, row.usd])).toEqual([["local", 0], ["plan", 0]]);
  });

  it("projects absolute paths, URLs and configured secrets before persistence", () => {
    const path = pathForTest();
    const value = "syntheticPrivateKey_123456789";
    const store = new UsageHistoryStore({ path, now: () => now, knownSecrets: () => [{ label: "test", value }] });
    for (const modelId of ["C:\\private\\model.gguf", "/home/private/model.gguf", "https://user:pass@private/model", value]) store.record({ ...call, modelId, providerId: value });
    const text = readFileSync(path, "utf8");
    for (const forbidden of [value, "private", "user:pass", "home", "gguf"]) expect(text).not.toContain(forbidden);
    expect(store.read().days["2026-11-12"]?.reduce((sum, row) => sum + row.calls, 0)).toBe(4);
  });

  it.each([
    "served at https://private.example.invalid/models/secret-project",
    "model (C:\\private\\sensitive-project\\weights.gguf)",
    "model from /home/private/secret-project/weights.gguf",
    "served from \\\\private-server\\secret-project\\weights.gguf",
    "source=file:///private/secret-project/weights.gguf",
    "served@/private/secret-project/weights.gguf",
    "model «/private/secret-project/weights.gguf»",
    "model (\\private\\secret-project\\weights.gguf)",
    "C:private\\secret-project\\weights.gguf",
  ])("projects embedded locations from both provider and model labels: %s", label => {
    for (const field of ["providerId", "modelId"] as const) {
      const path = pathForTest();
      const store = new UsageHistoryStore({ path, now: () => now });
      expect(store.record({ ...call, [field]: label })).toBe(true);
      const text = readFileSync(path, "utf8");
      expect(text).not.toContain("private");
      expect(text).not.toContain("secret-project");
      const row = store.read().days["2026-11-12"]?.[0];
      expect(row?.[field === "modelId" ? "model" : "providerId"]).toBe("[hidden-id]");
    }
  });

  it.each(["org/model-v1", "hf:org/model", "model:quant-q4_K_M", "model - draft"])("keeps ordinary model labels readable: %s", modelId => {
    const store = new UsageHistoryStore({ path: pathForTest(), now: () => now });
    expect(store.record({ ...call, modelId })).toBe(true);
    expect(store.read().days["2026-11-12"]?.[0]?.model).toBe(modelId);
  });

  it.each(["x".repeat(300), "model\u001b[31m", "__proto__"])("rejects unsafe or unbounded identifiers %s", modelId => {
    const store = new UsageHistoryStore({ path: pathForTest(), now: () => now });
    store.record({ ...call, modelId });
    expect(store.read().days).toEqual({});
  });

  it("refuses oversized or structurally damaged state without replacing it", () => {
    const path = pathForTest();
    for (const text of [" ".repeat(2 * 1024 * 1024 + 1), '{"version":1,"days":{"2026-11-12":[{}]}}']) {
      writeFileSync(path, text);
      new UsageHistoryStore({ path, now: () => now }).record(call);
      expect(readFileSync(path, "utf8")).toBe(text);
      expect(readUsageHistory(path).days).toEqual({});
    }
  });

  it("bounds rows and leaves no temporary files after normal writes", () => {
    const path = pathForTest();
    const store = new UsageHistoryStore({ path, now: () => now });
    for (let i = 0; i < 110; i++) store.record({ ...call, modelId: `m${i}` });
    expect(store.read().days["2026-11-12"]?.length).toBeLessThanOrEqual(100);
    expect(readdirSync(join(path, "..", "usage-history-write"))).toEqual(["mutex.sqlite"]);
  });

  it("evicts the oldest days at the total row budget so new days remain recordable", () => {
    const path = pathForTest();
    const days = Object.fromEntries(Array.from({ length: 40 }, (_, day) => [
      new Date(Date.UTC(2026, 9, 1 + day)).toISOString().slice(0, 10),
      Array.from({ length: 100 }, (_, model) => ({ billing: "cloud", providerId: "cloud", model: `m${model}`, calls: 1,
        inputTokens: 1, outputTokens: 1, cachedTokens: 0, usd: 0, pricedCalls: 0, unpricedCalls: 1 })),
    ]));
    writeFileSync(path, JSON.stringify({ version: 1, days }));
    const store = new UsageHistoryStore({ path, now: () => now });
    expect(store.record(call)).toBe(true);
    expect(store.read().days["2026-11-12"]?.[0]?.calls).toBe(1);
    expect(store.read().days["2026-10-01"]).toBeUndefined();
  });

  it("cleans an interrupted atomic-write temporary file before recording again", () => {
    const path = pathForTest();
    const folder = join(path, "..", "usage-history-write");
    mkdirSync(folder);
    writeFileSync(join(folder, "12345678-1234-1234-1234-123456789abc.tmp"), "interrupted write");
    const store = new UsageHistoryStore({ path, now: () => now });
    store.record(call);
    expect(readdirSync(folder)).toEqual(["mutex.sqlite"]);
  });

  it("serializes independent processes without losing increments", async () => {
    const path = pathForTest();
    const moduleUrl = new URL("./usage-history.ts", import.meta.url).href;
    // Refused transactions are observable, not lost successful writes. Retry those
    // outside the synchronous call; the production optional report never blocks to retry.
    const script = `import { UsageHistoryStore } from ${JSON.stringify(moduleUrl)}; const store = new UsageHistoryStore({path:${JSON.stringify(path)},now:()=>${now}}); for(let i=0;i<20;i++){let attempts=0;while(!store.record(${JSON.stringify(call)})){if(++attempts>30)throw new Error("record refused");await new Promise(r=>setTimeout(r,10));}}`;
    await Promise.all(Array.from({ length: 4 }, () => new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
      let stderr = "";
      child.stderr.on("data", chunk => { stderr += String(chunk); });
      child.on("error", reject);
      child.on("exit", code => code === 0 ? resolve() : reject(new Error(stderr)));
    })));
    expect(readUsageHistory(path).days["2026-11-12"]?.[0]?.calls).toBe(80);
  }, 20_000);

  it("recovers a crashed writer without repeatedly blocking completions", async () => {
    const path = pathForTest();
    const moduleUrl = new URL("./usage-history-io.ts", import.meta.url).href;
    const script = `import { writeHistoryTransaction } from ${JSON.stringify(moduleUrl)}; writeHistoryTransaction(${JSON.stringify(path)},()=>{process.exit(23)});`;
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { stdio: "ignore", windowsHide: true });
      child.on("error", reject);
      child.on("exit", code => code === 23 ? resolve() : reject(new Error(`unexpected exit ${code}`)));
    });
    const store = new UsageHistoryStore({ path, now: () => now });
    const start = performance.now();
    store.record(call);
    store.record(call);
    expect(performance.now() - start).toBeLessThan(500);
    expect(store.read().days["2026-11-12"]?.[0]?.calls).toBe(2);
  }, 20_000);
});

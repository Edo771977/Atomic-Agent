import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import * as durable from "../config/durable-write.js";
import { readHistoryText, writeHistoryTransaction, USAGE_HISTORY_MAX_BYTES } from "./usage-history-io.js";

afterEach(() => { vi.restoreAllMocks(); });
const fixture = () => {
  const directory = mkdtempSync(join(tmpdir(), "usage-io-"));
  const path = join(directory, "usage-history.json");
  writeFileSync(path, "before");
  return { path, folder: join(directory, "usage-history-write") };
};
it("keeps the previous file and cleans temporary data on a failed rename", () => {
  const { path, folder } = fixture();
  vi.spyOn(durable, "renameWithRetrySync").mockImplementationOnce(() => { throw new Error("rename failed"); });
  expect(() => writeHistoryTransaction(path, () => "after")).toThrow("rename failed");
  expect(readFileSync(path, "utf8")).toBe("before");
  expect(readdirSync(folder)).toEqual(["mutex.sqlite"]);
  expect(writeHistoryTransaction(path, () => "recovered")).toBe(true);
});
it("acknowledges an applied rename even if later cleanup fails, so a retry cannot double-count", () => {
  const { path } = fixture();
  vi.spyOn(durable, "syncDirectoryBestEffort").mockImplementationOnce(() => { throw new Error("post-rename failure"); });
  expect(writeHistoryTransaction(path, () => "after")).toBe(true);
  expect(readFileSync(path, "utf8")).toBe("after");
});
it("bounds reading before allocating or parsing a large history", () => {
  const { path } = fixture();
  writeFileSync(path, "x".repeat(USAGE_HISTORY_MAX_BYTES + 1));
  expect(() => readHistoryText(path)).toThrow("byte budget");
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readToolRunnerPayload } from "./tool-runner-payload.js";

it("never reads or deletes an unrelated innocent file used as a channel path", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-bootstrap-foreign-"));
  try {
    const path = join(root, "innocent.txt"); writeFileSync(path, "inert fixture");
    await expect(Promise.resolve().then(() => readToolRunnerPayload(path, "inert"))).rejects.toBeDefined();
    expect(readFileSync(path, "utf8")).toBe("inert fixture");
  } finally { rmSync(root, { force: true, recursive: true }); }
});

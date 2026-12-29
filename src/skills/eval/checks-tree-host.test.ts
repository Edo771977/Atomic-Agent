import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { runCheck } from "./checks.js";

const host = it.runIf(process.env.ATOMIC_AGENT_SKILL_TREE_HOST === "1");
const probe = `
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const depth = Number(process.argv[2]);
if (depth > 0) {
  spawn(process.execPath, [__filename, String(depth - 1)], { stdio: "inherit" });
} else {
  process.on("SIGTERM", () => {});
  writeFileSync("started", "yes");
  if (depth === 0) setTimeout(() => writeFileSync("late", "bad"), 1300);
}
`;

for (const depth of [-1, 0, 1, 2]) {
  host("observes the command and its descendants at depth " + depth, async () => {
    const workingDir = await mkdtemp(join(tmpdir(), "skill check with spaces "));
    try {
      await writeFile(join(workingDir, "probe file.cjs"), probe);
      const start = performance.now();
      const outcome = await runCheck({
        type: "command", run: `node "probe file.cjs" ${depth}`, timeoutMs: depth < 0 ? 5000 : 500,
      }, { answer: "", workingDir });
      const elapsed = Math.round(performance.now() - start);
      console.log("elapsed", depth, elapsed);
      expect(await readFile(join(workingDir, "started"), "utf8")).toBe("yes");
      if (depth < 0) {
        expect(outcome).toMatchObject({ passed: true, detail: "exit 0" });
        return;
      }
      expect(outcome).toMatchObject({ passed: false, detail: "timed out after 500ms" });
      await expect(readFile(join(workingDir, "late"))).rejects.toMatchObject({ code: "ENOENT" });
      await delay(2000);
      await expect(readFile(join(workingDir, "late"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(workingDir, { recursive: true, force: true });
    }
  });
}

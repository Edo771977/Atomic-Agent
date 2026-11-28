import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("documents skill scripts and cron records separately from provider executable sanitization", () => {
  const text = readFileSync(new URL("README.md", import.meta.url), "utf8");
  for (const phrase of ["Skill scripts are copied", "not executed during import", "cron is opt-in", "schedules are retained", "not a script sanitizer"]) expect(text).toContain(phrase);
});

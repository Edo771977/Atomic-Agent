import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { hasOwnerOnlyWindowsAcl, restrictWindowsAcl } from "./windows-acl.js";

it.runIf(process.platform === "win32" && process.env.ATOMIC_AGENT_ACL_HOST === "1")(
  "verifies a private file from the invoking shell without changing its module search path", () => {
    const dir = mkdtempSync(join(tmpdir(), "acl host "));
    const path = join(dir, "empty file");
    const inherited = process.env.PSModulePath;
    try {
      expect(hasOwnerOnlyWindowsAcl(path)).toBe(false);
      writeFileSync(path, "", { flag: "wx" });
      expect(restrictWindowsAcl(path)).toBe(true);
      expect(hasOwnerOnlyWindowsAcl(path)).toBe(true);
      expect(process.env.PSModulePath).toBe(inherited);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

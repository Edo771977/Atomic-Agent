import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";

type Kind = "dir" | "file";
const available = new Map<Kind, boolean>();

/** Probe once per kind in this test environment. Fixture errors always propagate. */
export function canSymlink(kind: Kind): boolean {
  const cached = available.get(kind);
  if (cached !== undefined) return cached;
  const dir = mkdtempSync(join(tmpdir(), "atomic-link-check-"));
  try {
    const target = join(dir, "target");
    if (kind === "dir") mkdirSync(target);
    else writeFileSync(target, "");
    try {
      symlinkSync(target, join(dir, "link"), kind);
    } catch (error) {
      if (process.platform !== "win32" || process.env.CI !== undefined ||
          (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
      available.set(kind, false);
      return false;
    }
    available.set(kind, true);
    return true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function directoryLinks(): Array<"junction" | "dir"> {
  if (process.platform !== "win32") return ["dir"];
  return canSymlink("dir") ? ["junction", "dir"] : ["junction"];
}

export function itWithFileLink(name: string, run: () => void | Promise<void>): void {
  const availableHere = canSymlink("file");
  it.skipIf(!availableHere)(availableHere ? name : name + " (symlink non consentiti su questo host)", run);
}

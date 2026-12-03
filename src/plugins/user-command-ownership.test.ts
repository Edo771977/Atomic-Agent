import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { listUserCommands } from "./user-commands.js";

let root: string;
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); });

it("reserves profile names before project command metadata", () => {
  const workingDir = root = realpathSync.native(mkdtempSync(join(tmpdir(), "command-review-")));
  const stateDir = join(workingDir, "state");
  for (const root of [join(stateDir, "commands"), join(workingDir, ".claude", "commands")]) {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "review.md"), "fixture");
  }
  expect(listUserCommands({ stateDir, workingDir, includeProject: true }).commands.find(c => c.name === "review")?.source).toBe("profile");
});


import { describe, vi } from "vitest";

describe("root identity", () => {
  it.each(["profile", "project"] as const)("skips a %s commands directory resolved elsewhere", source => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "command-root-")));
    const workingDir = join(root, "work"), stateDir = join(root, "state");
    const dir = source === "profile" ? join(stateDir, "commands") : join(workingDir, ".claude", "commands");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "fixture.md"), "sample");
    const native = realpathSync.native;
    const spy = vi.spyOn(realpathSync, "native").mockImplementation(((path: string) => path === dir ? join(root, "other") : native(path)) as typeof native);
    try { expect(listUserCommands({ stateDir, workingDir, includeProject: true }).commands).toEqual([]); }
    finally { spy.mockRestore(); }
  });
});

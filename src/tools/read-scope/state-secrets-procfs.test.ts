import { afterEach, expect, it, vi } from "vitest";
import { findShellStateSecrets, findStateSecretReads } from "./state-secrets.js";

// Exercise the Linux path grammar even when Vitest itself runs on Windows.
// Keep the real classifiers and the real user-path validation.
vi.mock("node:path", async importOriginal => {
  const path = await importOriginal<typeof import("node:path")>();
  return { ...path, ...path.posix, default: path.posix };
});

afterEach(() => vi.restoreAllMocks());

it("classifies direct procfs reads even without state secret files", () => {
  vi.spyOn(process, "platform", "get").mockReturnValue("linux");
  expect(findStateSecretReads("os.fs.read", { path: "/proc/self/environ" }, { workingDir: "/" }, { stateDir: "/atomic-state", files: [] })).toHaveLength(1);
});

it.each([
  "cd /proc/self && cat environ", "cd /proc && cat self/environ",
  "cat /proc/$(resolve pid)/environ", "pushd /proc/self && cat environ",
  "grep -r synthetic /proc/self", "find /proc/123 -type f",
])("recognizes procfs access via %s", cmd => {
  const stateDir = "/home/operator/.atomic-agent";
  expect(findShellStateSecrets({ cmd }, { workingDir: "/elsewhere" },
    { stateDir, files: [stateDir + "/serve-api.key"] }, { home: "/home/operator", platform: "linux" })).not.toEqual([]);
});

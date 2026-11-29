import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { buildOsSandboxPolicy, wrapWithOsSandbox } from "./os-sandbox.js";

it.skipIf(process.platform !== "linux")("uses the canonical socket target once when both environment paths name the same file", () => {
  const dir = mkdtempSync(join(tmpdir(), "socket-mask-alias-"));
  const file = join(realpathSync(dir), "socket-fixture");
  const link = join(dir, "alias");
  try {
    writeFileSync(file, "");
    symlinkSync(file, link);
    vi.stubEnv("DOCKER_HOST", `unix://${file}`);
    vi.stubEnv("CONTAINER_HOST", `unix://${link}`);
    const policy = buildOsSandboxPolicy({ workspaceRoots: [dir], network: false });
    const wrapped = wrapWithOsSandbox("true", [], policy, { bwrap: "/usr/bin/bwrap" });
    if (!wrapped.ok) throw new Error(wrapped.reason);
    const targets = wrapped.args.filter((value, i, args) => args[i - 1] === "/dev/null" && args[i - 2] === "--ro-bind");
    expect(targets.filter(target => target === file)).toHaveLength(1);
    expect(targets).not.toContain(link);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

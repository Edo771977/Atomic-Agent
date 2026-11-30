import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("refuses child imports with exit 77 when runtime consent is unavailable, even with --yes", () => {
  const state = mkdtempSync(join(tmpdir(), "child-import-"));
  try {
    const env = "GROQ_API_KEY=inert-sentinel\n"; writeFileSync(join(state, ".env"), env);
    const config = '{"version":80,"privateFixture":"config-sentinel"}\n';
    writeFileSync(join(state, "config.json"), config);
    const before = readdirSync(state);
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/cli/index.ts", "import", "atomic-agent", "--source", state, "--migrate-secrets", "--yes"], { cwd: process.cwd(), encoding: "utf8", timeout: 30_000, env: { ...process.env, ATOMIC_AGENT_STATE_DIR: state, ATOMIC_AGENT_TOOL_CHILD: "1", ATOMIC_AGENT_OFFLINE: "1" } });
    expect(result.status).toBe(77);
    expect(result.stderr).toContain("CLI consent unavailable");
    expect(result.stdout + result.stderr).not.toContain("inert-sentinel");
    expect(readdirSync(state)).toEqual(before);
    expect(readFileSync(join(state, ".env"), "utf8")).toBe(env);
    expect(readFileSync(join(state, "config.json"), "utf8")).toBe(config);
  } finally { rmSync(state, { recursive: true, force: true }); }
}, 35_000);

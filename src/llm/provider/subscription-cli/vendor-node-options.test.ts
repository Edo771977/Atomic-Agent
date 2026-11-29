import { expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { cliChildEnv } from "./cli-child-env.js";
vi.mock("../../../config/index.js", () => ({ getConfig: () => ({}) }));
for (const vendor of ["claude", "codex"] as const) {
  it.each([
    ["--use-system-ca", "--use-system-ca"], ["--max-old-space-size=4096", "--max-old-space-size=4096"],
    ["--max-old-space-size 4096", "--max-old-space-size=4096"],
    ["--use-system-ca --max-old-space-size=2048", "--use-system-ca --max-old-space-size=2048"],
    ["--max-old-space-size=1024 --use-system-ca", "--max-old-space-size=1024 --use-system-ca"],
    ["--use-system-ca --max-old-space-size 2048", "--use-system-ca --max-old-space-size=2048"],
  ])(`${vendor} retains only admitted Node options: %s`, (NODE_OPTIONS, expected) => {
    expect(cliChildEnv([], { NODE_OPTIONS }, vendor).NODE_OPTIONS).toBe(expected);
  });
  it.each([
    "--require ./fixture.cjs", "--import ./fixture.mjs", "--use-system-ca --require ./fixture.cjs",
    "--max-old-space-size=2048 --import=./fixture.mjs", "--inspect", "--eval=fixture",
    "--max-old-space-size=4096suffix", "--max-old-space-size=-1", "--max-old-space-size",
    "--use-system-ca\n--require ./fixture.cjs", "--use-system-ca;fixture", "--use-system-ca --trace-warnings",
  ])(`${vendor} drops an entire unsafe Node option value: %s`, NODE_OPTIONS => {
    expect(cliChildEnv([], { NODE_OPTIONS }, vendor).NODE_OPTIONS).toBeUndefined();
  });
  it(`${vendor} applies the Node option policy case-insensitively`, () => {
    expect(cliChildEnv([], { node_options: "--use-system-ca" }, vendor).node_options).toBe("--use-system-ca");
  });
}
it("starts an inert Node child with the normalized inherited heap option", () => {
  const env = cliChildEnv([], { NODE_OPTIONS: "--max-old-space-size 4096" }, "codex");
  const result = spawnSync(process.execPath, ["-e", "process.stdout.write('fixture')"], { env, encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0); expect(result.stdout).toBe("fixture");
});

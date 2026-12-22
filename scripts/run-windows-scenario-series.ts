import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function vitest(args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["node_modules/vitest/vitest.mjs", ...args], {
      cwd: root, stdio: "inherit", windowsHide: true,
    });
    child.once("error", reject);
    child.once("close", code => resolve(code ?? 1));
  });
}

/** Queue all requested series in one invocation, including repeated filters. */
export async function runSeries(platform: NodeJS.Platform, enabled: string | undefined,
  filters: string[], start = vitest): Promise<number> {
  if (platform !== "win32" || enabled !== "1") {
    throw new Error("Windows scenario series require ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1 on Windows");
  }
  let failed = false;
  for (const filter of filters.length ? filters : [undefined]) {
    const args = ["run", "src/runtime/scenario-consumer-e2e.test.ts"];
    if (filter !== undefined) args.push("-t", filter);
    const status = await start(args);
    if (status !== 0) failed = true;
  }
  return failed ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = await runSeries(process.platform, process.env.ATOMIC_AGENT_SCENARIO_REPLAY_E2E, process.argv.slice(2));
}

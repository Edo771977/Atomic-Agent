import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { USER_CONFIG_DEFAULTS, getUserConfigPath, writeUserConfigFileSync } from "../config/index.js";
import { resolvePidFilePath } from "../local-llm/backend-paths.js";

it("real models stop forgets a reused PID on a free port and exits zero without signalling the foreign process", async () => {
  const state = mkdtempSync(join(tmpdir(), "cli-reused-engine-"));
  let foreign: ChildProcess | undefined;
  try {
    const server = createServer(); await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as AddressInfo).port;
    await new Promise<void>(done => server.close(() => done()));
    const data = join(state, "models"); mkdirSync(data);
    writeUserConfigFileSync(getUserConfigPath(state), { ...USER_CONFIG_DEFAULTS, localModels: {
      ...USER_CONFIG_DEFAULTS.localModels, mode: "managed", managed: { ...USER_CONFIG_DEFAULTS.localModels.managed, engine: "llama-server", port },
      embeddings: { ...USER_CONFIG_DEFAULTS.localModels.embeddings, enabled: false },
    } });
    foreign = process.platform === "win32" ? spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore", windowsHide: true }) : spawn("sleep", ["300"], { stdio: "ignore" });
    await new Promise<void>((done, reject) => { foreign!.once("spawn", done); foreign!.once("error", reject); });
    const file = resolvePidFilePath(data); writeFileSync(file, String(foreign.pid));
    writeFileSync(`${file}.identity.json`, JSON.stringify({ pid: foreign.pid, pidStartTimeMs: 1, pidExecutable: "foreign-record" }));
    const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "src/cli/index.ts", "models", "stop"], {
      cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
      env: { ...process.env, ATOMIC_AGENT_STATE_DIR: state, ATOMIC_AGENT_TOOL_CHILD: "0", ATOMIC_AGENT_OFFLINE: "1" },
    });
    let stdout = "", stderr = "";
    child.stdout!.on("data", chunk => { stdout += chunk; }); child.stderr!.on("data", chunk => { stderr += chunk; });
    const code = await new Promise<number | null>((done, reject) => { child.once("error", reject); child.once("close", done); });
    expect(code, stderr).toBe(0);
    expect(stdout).toMatch(/stopped/);
    expect(stderr).not.toContain("still holds port");
    expect(existsSync(file)).toBe(false);
    expect(foreign.exitCode).toBeNull(); expect(foreign.signalCode).toBeNull();
  } finally {
    if (foreign && foreign.exitCode === null && foreign.signalCode === null) {
      const closed = new Promise<void>(done => foreign!.once("close", () => done())); foreign.kill("SIGKILL"); await closed;
    }
    rmSync(state, { recursive: true, force: true });
  }
}, 120_000);

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { restrictWindowsAcl } from "../config/windows-acl.js";

it.each(["env", "file", "stdin", "env-and-dotenv", "dotenv-only", "keychain"])("real serve handles a %s key, clears its parent env and starts children without it", async mode => {
  const sentinel = "w52RealStartup_91.opaqueCredential";
  const dir = mkdtempSync(join(tmpdir(), "w52-startup-"));
  const keyFile = join(dir, "owner.key");
  const env: NodeJS.ProcessEnv = { ...process.env, ATOMIC_AGENT_STATE_DIR: dir, ATOMIC_AGENT_OFFLINE: "1", ATOMIC_AGENT_ANALYTICS: "off" };
  delete env.ATOMIC_AGENT_API_KEY;
  delete env.ATOMIC_AGENT_TOOL_CHILD;
  // PowerShell 7 exports its own module path, incompatible with Windows PowerShell 5.
  for (const name of Object.keys(env)) if (name.toUpperCase() === "PSMODULEPATH") delete env[name];
  if (mode === "env" || mode === "env-and-dotenv" || mode === "keychain") env.ATOMIC_AGENT_API_KEY = sentinel;
  if (mode === "env-and-dotenv" || mode === "dotenv-only") writeFileSync(join(dir, ".env"), `ATOMIC_AGENT_API_KEY=${sentinel}\n`, { mode: 0o600 });
  const args = ["--port", "0", "--cwd", dir, "--no-parent-exit"];
  if (mode === "file") {
    writeFileSync(keyFile, sentinel, { mode: 0o600 });
    if (process.platform === "win32") expect(restrictWindowsAcl(keyFile)).toBe(true);
    args.push("--api-key-file", keyFile);
  }
  if (mode === "keychain") args.push("--test-keychain");
  if (mode === "stdin") args.push("--api-key-stdin");
  const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("./fixtures/serve-key-probe.mjs", import.meta.url)), ...args], {
    env, windowsHide: true, stdio: ["pipe", "pipe", "pipe", "ipc"],
  });
  if (mode === "stdin") child.stdin!.end(sentinel + "\n");
  let output = "";
  child.stdout!.on("data", chunk => { output += String(chunk); });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const exited = new Promise(resolve => child.once("exit", resolve));
  try {
    const url = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("serve startup deadline: " + output.slice(0, 1500) + output.slice(-1500))), 45_000);
      child.once("error", reject);
      child.once("exit", code => reject(new Error(`serve exited ${code}: ${output.slice(0, 1500) + output.slice(-1500)}`)));
      child.stderr!.on("data", chunk => {
        output += String(chunk);
        const match = /serve listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
        if (match) { clearTimeout(timer); resolve(match[1]!); }
      });
    });
    expect((await fetch(url + "/api/capabilities")).status).toBe(401);
    expect((await fetch(url + "/api/capabilities", { headers: { authorization: `Bearer ${sentinel}` } })).status).toBe(mode === "dotenv-only" ? 401 : 200);
    const probe = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("child environment probe deadline")), 15_000);
      child.once("message", resolve);
    });
    child.send("probe");
    expect(await probe).toEqual({ parent: false, ordinary: "false", shell: "false", mcp: "false", helper: "false", worker: false });
    clearTimeout(timer);
    expect(output).not.toContain(sentinel);
  } finally {
    clearTimeout(timer);
    if (child.connected) child.send("stop");
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 10_000))]);
    if (child.exitCode === null) { child.kill(); await exited; }
    rmSync(dir, { recursive: true, force: true });
  }
}, 70_000);

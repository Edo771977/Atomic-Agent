import { execFileSync } from "node:child_process";
import { mkdtemp, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { pickAvailableLoopbackPort, spawnChrome, stopChrome } from "./spawn-chrome.js";

const live = process.platform === "darwin" && process.env.ATOMIC_AGENT_SCENARIO_REPLAY_E2E === "1";

// An actual process tree, with a local stand-in for CDP. The helper ignores
// TERM and has a finite lifetime even on the unfixed baseline.
const script = [
  'const {spawn}=require("node:child_process");',
  'const child=spawn(process.execPath, ["-e",process.argv[1]], {stdio:["ignore","pipe","ignore"]});',
  'child.stdout.once("data", () => require("node:http").createServer((req,res)=>',
  'res.end(JSON.stringify([process.pid,child.pid]))).listen(+process.argv[2],"127.0.0.1"));',
].join("\n");
const helper = 'process.on("SIGTERM",()=>{});console.log("ready");setTimeout(()=>process.exit(),13000);';

function snapshot() {
  const table = new Map<number, string>();
  for (const line of execFileSync("/bin/ps", ["-eo", "pid=,state=,lstart="], { encoding: "utf8" }).trim().split("\n")) {
    const [pid, state, ...birth] = line.trim().split(/\s+/);
    if (!Number.isInteger(Number(pid)) || !state || birth.length !== 5) throw Error("Incomplete process identity");
    if (!state.includes("Z")) table.set(Number(pid), birth.join(" "));
  }
  expect(table.has(process.pid)).toBe(true);
  return table;
}

const cases = [false, true].flatMap(stubborn => Array.from({ length: 20 }, (_, round) => ({ stubborn, round })));
it.runIf(live).each(cases)("drains its own uncooperative helper, stubborn root $stubborn, round $round", async ({ stubborn }) => {
  const userDataDir = await mkdtemp(join(tmpdir(), "browser session "));
  try {
    const cdpPort = await pickAvailableLoopbackPort();
    const executablePath = join(userDataDir, "node with spaces");
    await symlink(process.execPath, executablePath);
    const profile = join(userDataDir, "project space", "nested");
    await mkdir(profile, { recursive: true });
    const root = stubborn ? 'process.on("SIGTERM",()=>{});setTimeout(()=>process.exit(),13000);' + script : script;
    const { proc, cdpUrl } = await spawnChrome({
      executablePath, cdpPort, userDataDir: profile, readinessTimeoutMs: 3000,
      args: ["--input-type=commonjs", "-e", root, helper, String(cdpPort)],
    });
    let owned: number[], before: Map<number, string>;
    try {
      owned = await (await fetch(cdpUrl + "/json/version")).json() as number[];
      before = snapshot();
      expect(owned).toHaveLength(2);
      for (const pid of owned) expect(before.has(pid)).toBe(true);
    } finally { await stopChrome(proc, stubborn ? 100 : 3000); }
    await delay(100);
    const after = snapshot();
    expect(owned.filter(pid => after.get(pid) === before.get(pid))).toEqual([]);
  } finally { await rm(userDataDir, { recursive: true, force: true }); }
});

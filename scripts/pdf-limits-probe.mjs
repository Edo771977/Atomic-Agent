// Optional Linux control. Run in a disposable, offline, read-only cgroup v2 container.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fixtures, sentinel } from "./pdf-fixtures.mjs";

if (process.env.ATOMIC_AGENT_PDF_PROBE !== "1") process.exit(2);
const read = path => readFileSync(path, "utf8").trim();
const cgroup = file => Number(read("/sys/fs/cgroup/" + file));
function limits() {
  assert.equal(cgroup("memory.max"), 512 * 1024 * 1024);
  assert.equal(cgroup("memory.swap.max"), 0);
  assert.deepEqual(read("/proc/net/dev").split("\n").slice(2).map(s => s.split(":")[0].trim()), ["lo"]);
  assert.match(read("/proc/self/status"), /^CapEff:\s+0+$/m);
  assert.match(read("/proc/self/status"), /^NoNewPrivs:\s+1$/m);
  assert(process.getuid() !== 0);
}
limits();
const { GlobalFonts } = await import("@napi-rs/canvas");
assert(GlobalFonts.registerFromPath("DejaVuSans.ttf"));
const { cases } = await fixtures(1);
for (let round = 1; round <= 20; round++) {
  limits();
  assert.throws(() => writeFileSync("/tmp/probe-test", "ok", { flag: "wx" }), { code: "EROFS" });
  for (const [name, input] of Object.entries(cases)) {
    const start = performance.now();
    const child = spawnSync(process.execPath, ["--permission", "--allow-addons",
      "--allow-fs-read=/probe/node_modules", "--allow-fs-read=/probe/scripts/node_modules",
      "--max-old-space-size=256", "scripts/pdf-render-probe.mjs", "a", "none"],
    { input, timeout: 30000, killSignal: "SIGKILL" });
    assert.equal(child.status, 0, child.signal ?? child.error?.code);
    assert(!child.stdout.includes(sentinel) && !child.stderr.includes(sentinel));
    const { outcome, pages, cpu, rss } = JSON.parse(child.stdout.toString().trim().split("\n").at(-1));
    assert.equal(outcome, ["pair", "large"].includes(name) ? "before" : "rendered");
    console.log(JSON.stringify({ round, name, outcome, pages, cpu, rss, ms: performance.now() - start }));
  }
}
console.log(JSON.stringify({ peak: cgroup("memory.peak"), events: read("/sys/fs/cgroup/memory.events") }));

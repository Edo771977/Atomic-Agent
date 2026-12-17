import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { lstatSync, realpathSync, readlinkSync, watch } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fixtures, sentinel, reference } from "./pdf-fixtures.mjs";

if (process.env.ATOMIC_AGENT_PDF_PROBE !== "1") process.exit(2);
const win = process.platform === "win32", poppler = win && process.env.PDFTOPPM;
const python = process.env.PDF_PROBE_PYTHON;
let shortFolder, killErrors = 0;
const root = await mkdtemp(join(tmpdir(), "pdf probe "));
const other = win && process.env.PDF_PROBE_DRIVE === "D" ? await mkdtemp("D:\\pdf probe ") : undefined;
const project = join(root, "sub project"), state = join(root, "state"), temp = join(root, "temp");
process.env.ATOMIC_AGENT_STATE_DIR = state;
let hits = 0;
const listener = createServer(s => { hits++; s.destroy(); });
const script = name => join(import.meta.dirname, name);
const modules = resolve(import.meta.dirname, "../node_modules");
const paths = [modules, realpathSync(modules), script("node_modules")];
if (lstatSync(modules).isSymbolicLink()) paths.push(resolve(modules, "..", readlinkSync(modules)));
const restricted = ["--permission", "--allow-addons", "--max-old-space-size=256",
  ...paths.map(p => "--allow-fs-read=" + p)];

function gone(pid) {
  try { process.kill(pid, 0); return false; }
  catch (e) { return e.code === "ESRCH"; }
}

async function run(command, args, input, port, delay = false) {
  const start = performance.now(), proxy = "http://127.0.0.1:" + port;
  const env = { ATOMIC_AGENT_PDF_PROBE: "1", ATOMIC_AGENT_STATE_DIR: state,
    TMPDIR: temp, TMP: temp, TEMP: temp, HOME: temp, HTTP_PROXY: proxy, HTTPS_PROXY: proxy,
    ...(win ? { SystemRoot: process.env.SystemRoot } : {}) };
  const child = spawn(command, args, { env, windowsHide: true, cwd: temp, detached: !win });
  let killed = false;
  function stop() {
    killed = true;
    if (win) {
      try {
        execFileSync(join(process.env.SystemRoot, "System32", "taskkill.exe"),
          ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5000, stdio: "ignore" });
      } catch {
        killErrors++;
        child.kill("SIGKILL");
      }
    }
    else process.kill(-child.pid, "SIGKILL");
  }
  const timer = setTimeout(stop, 30000);
  const stdout = [], stderr = [];
  let short;
  child.stdout.on("data", b => {
    stdout.push(b);
    if (delay && !short) short = setTimeout(stop, 50);
  });
  child.stderr.on("data", b => stderr.push(b));
  child.stdin.end(input);
  const code = await new Promise((ok, fail) => {
    child.once("error", fail);
    child.once("close", ok);
  }).finally(() => { clearTimeout(timer); clearTimeout(short); });
  assert.equal(killed, delay);
  if (!delay) assert.equal(code, 0);
  assert(gone(child.pid));
  const out = Buffer.concat(stdout), err = Buffer.concat(stderr);
  assert(!out.includes(sentinel) && !err.includes(sentinel));
  return { out, err, ms: performance.now() - start };
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const token of a) {
    const next = [prev[0] + 1];
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(next[j] + 1, prev[j + 1] + 1, prev[j] + Number(token !== b[j])));
    prev = next;
  }
  return prev.at(-1) / a.length;
}

async function measureOcr(png, round, source) {
  const { createMediaTextConsumer } = await import("../src/runtime/media-text-consumer.ts");
  const { ApprovalGate } = await import("../src/approval/approval-gate.ts");
  let consent = 0;
  const approvals = new ApprovalGate({ emit(req) {
    assert(!JSON.stringify(req).includes(sentinel));
    consent++;
    approvals.resolve({ approvalId: req.approvalId, approved: true });
  } });
  const consumer = createMediaTextConsumer({ approvals, stateDir: state, localModelsDataDir: state,
    checkRead: async () => null, readRoots: () => [project], protectedInputs: () => [state],
    knownSecrets: () => [], offline: () => true });
  await writeFile(join(project, "cartella lunga", "foto mia.png"), png);
  const file = join(source === "original" && shortFolder ? shortFolder : round % 2 ? "cartella lunga" : "alias", "foto mia.png");
  const result = await consumer.execute(file, { sessionId: "probe", stepIndex: 0,
    workingDir: project, signal: new AbortController().signal }, "ita+eng");
  assert(!JSON.stringify(result).includes(sentinel));
  assert.equal(result.status, "ok", result.reason);
  assert.equal(consent, 1);
  assert.equal(result.image.languages, "ita+eng");
  const text = result.text.split("\n").slice(2, -1).join(" ").trim().normalize("NFC");
  assert(text.length);
  assert.deepEqual(await readdir(state), []);
  console.log(JSON.stringify({ round, source, cer: distance(reference, text),
    wer: distance(reference.split(" "), text.split(/\s+/)) }));
}

async function admission(bytes, folder) {
  const { admitMediaFile, readMediaDescriptor, MediaFileTooLargeError } =
    await import("../src/tools/os/media-text/media-text-admission.ts");
  const name = join(folder, "file prova.pdf");
  const ctx = { sessionId: "probe", workingDir: folder, stepIndex: 0, signal: new AbortController().signal };
  const deps = { checkRead: async () => null, readRoots: () => [folder], protectedInputs: () => [state] };
  await writeFile(name, bytes);
  const pin = await admitMediaFile(name, ctx, deps, undefined, 32 * 1024 * 1024);
  assert((await readMediaDescriptor(pin, ctx, deps)).equals(bytes));
  await assert.rejects(admitMediaFile(name, ctx, deps, undefined, bytes.length - 1), MediaFileTooLargeError);
}

async function sample(mode, name, input, port, round) {
  assert(input.length <= 65536);
  const files = [0, 0], baseline = hits;
  const watchers = [temp, state].map((dir, i) => watch(dir, () => { files[i]++; }));
  try {
    const clock = name === "clock";
    const args = [...(mode === "c" ? [] : restricted), script("pdf-render-probe.mjs"), mode, name, String(port)];
    const node = await run(process.execPath, args, input, port, clock);
    const row = JSON.parse(node.out.toString().trim().split("\n").at(-1));
    let png = row.png && Buffer.from(row.png, "base64");
    delete row.png;
    let ms = node.ms;
    // Discard a late preflight result even if the worker printed it before exit.
    if (clock) row.outcome = "timeout";
    if (row.outcome === "admitted") {
      const ext = await run(python, ["-I", script("pdf-poppler-probe.py"), poppler], input, port);
      const stats = JSON.parse(ext.err.toString().trim().split("\n").at(-1));
      assert(gone(stats.pid));
      ms += ext.ms;
      row.cpu += stats.cpu;
      row.popplerKiB = stats.rss;
      row.popplerMs = stats.ms;
      png = ext.out;
      row.outcome = png.length ? "rendered" : "during";
    }
    if (clock) assert.equal(row.popplerMs, undefined);
    assert.equal(row.outcome, clock ? "timeout" : ["pair", "large"].includes(name) ? "before" : "rendered");
    if (name === "pair") assert.equal(row.pages, 2);
    if (name === "large") assert(row.pixels > 40_000_000);
    if (row.outcome === "rendered") assert.equal(png.readUInt32BE(), 0x89504e47);
    assert(row.rss > 0 && row.rss <= 512 * 1024 && ms < 30000);
    const residue = await readdir(temp);
    assert.deepEqual(await readdir(state), []);
    const positive = name === "disk" && mode === "c";
    assert.equal(hits - baseline, Number(positive));
    if (name === "disk") {
      assert.equal(row.write, positive);
      assert.equal(row.socket, positive ? "connected" : "ERR_ACCESS_DENIED");
    }
    assert.deepEqual(residue, positive ? ["test.tmp"] : []);
    if (positive) await rm(join(temp, "test.tmp"));
    console.log(JSON.stringify({ round, mode, name, ...row, ms, files, hits: hits - baseline, residue: residue.length }));
    return png;
  } finally { watchers.forEach(w => w.close()); }
}

try {
  await mkdir(project);
  for (const dir of [state, temp, join(project, "cartella lunga")]) await mkdir(dir, { mode: 0o700 });
  await symlink(join(project, "cartella lunga"), join(project, "alias"), win ? "junction" : "dir");
  if (win && python) {
    shortFolder = execFileSync(python, ["-I", "-c",
      "import ctypes as c; b=c.create_unicode_buffer(256); assert c.windll.kernel32.GetShortPathNameW('cartella lunga',b,256); print(b.value)"],
    { cwd: project, encoding: "utf8", windowsHide: true }).trim();
    console.log(JSON.stringify({ shortAlias: shortFolder.includes("~"), otherDrive: Boolean(other) }));
  }
  await new Promise(ok => listener.listen(0, "127.0.0.1", ok));
  const { port } = listener.address();
  const { cases, png } = await fixtures(port);
  for (let round = 1; round <= 20; round++) {
    await admission(cases.scan, other ?? project);
    await measureOcr(png, round, "original");
    for (const mode of poppler ? ["a", "b", "c"] : ["a", "c"]) {
      for (const [name, data] of Object.entries(cases)) {
        const rendered = await sample(mode, name, data, port, round);
        if (name === "scan") await measureOcr(rendered, round, mode);
      }
    }
  }
  console.log(JSON.stringify({ killErrors }));
  assert.equal(killErrors, 0);
} finally {
  listener.close();
  if (other) await rm(other, { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
}

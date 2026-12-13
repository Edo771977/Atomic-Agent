/** Every real filesystem/process/network test is opt-in. No personal recordings. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, lstat, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import { createReadTargetCheck } from "../../read-scope/confine-reads.js";
import { resolveFfmpegBinary, resolveWhisperBinary } from "../../audio/whisper-binary.js";
import { resolveWhisperModel } from "../../audio/whisper-models.js";
import { admitMediaFile, readMediaDescriptor } from "./media-text-admission.js";
import { downloadMediaModel } from "./media-text-download.js";
import { consumeMediaText } from "./media-text-consumer.js";
import { runMediaProcess } from "./media-text-process.js";

const host = process.env.ATOMIC_AGENT_MEDIA_TEXT_HOST_TESTS === "1";
const e2e = process.env.ATOMIC_AGENT_MEDIA_TEXT_E2E === "1";
const folders: string[] = [];
afterEach(async () => { for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true }); });
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "atomic-media-host-")); folders.push(dir);
  const project = join(dir, "project with spaces 音声"), scratch = join(dir, "private"), models = join(dir, "models");
  await Promise.all([project, scratch, models].map(p => mkdir(p, { mode: 0o700 })));
  return { dir, project, scratch, models };
}
describe.skipIf(!host)("media-text native boundaries (executed only with ATOMIC_AGENT_MEDIA_TEXT_HOST_TESTS=1)", () => {
  it.each(Array.from({ length: 20 }, (_, i) => i + 1))("owned real process tree cancelled, repetition %i", async () => {
    const f = await fixture(), pidFile = join(f.scratch, "owned-pids.json"), controller = new AbortController();
    const script = 'const cp=require("node:child_process"),fs=require("node:fs");const c=cp.spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});fs.writeFileSync(process.argv[1],JSON.stringify([process.pid,c.pid]));setInterval(()=>{},1000);';
    const pending = runMediaProcess(process.execPath, ["-e", script, pidFile], { signal: controller.signal, timeoutMs: 5000 });
    let pids: number[] = [];
    try {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        try { pids = JSON.parse(await readFile(pidFile, "utf8")) as number[]; break; } catch { await new Promise(resolve => setTimeout(resolve, 10)); }
      }
      expect(pids).toHaveLength(2); controller.abort(); expect((await pending).code).toBeNull();
      const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
      const deadlineGone = Date.now() + 2000;
      while (pids.some(alive) && Date.now() < deadlineGone) await new Promise(resolve => setTimeout(resolve, 10));
      expect(pids.filter(alive)).toEqual([]);
    } finally { controller.abort(); await pending; }
  });
  it.each(Array.from({ length: 20 }, (_, i) => i + 1))("descriptor and local download control, repetition %i", async () => {
    const f = await fixture(), controller = new AbortController();
    const file = join(f.project, "subfolder", "ordinary 音声.wav"); await mkdir(dirname(file)); await writeFile(file, "RIFF owned fixture");
    const ctx = { sessionId: "host", workingDir: f.project, signal: controller.signal, stepIndex: 0 };
    const gate = new ApprovalGate({ emit: () => { throw new Error("ordinary scoped file must not ask for a read root"); } });
    const deps = { readRoots: () => [f.project], protectedInputs: () => [],
      checkRead: createReadTargetCheck({ grantedDirs: () => [], readScope: () => "working-dir", approvals: { approvals: gate, approvalRequired: true } }) };
    const admitted = await admitMediaFile(file, ctx, deps);
    expect((await readMediaDescriptor(admitted, ctx, deps)).toString()).toBe("RIFF owned fixture");
    await writeFile(file, "changed fixture"); await expect(readMediaDescriptor(admitted, ctx, deps)).rejects.toThrow();
    const bytes = Buffer.from("own model transfer fixture"), digest = createHash("sha256").update(bytes).digest("hex");
    let requests = 0;
    const server = createServer((_req, res) => { requests++; res.writeHead(200, { "content-length": bytes.length }); res.end(bytes); });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address(); if (!address || typeof address === "string") throw new Error("no test port");
      const url = `http://127.0.0.1:${address.port}/model`, policy = { networkAllowed: () => true, allowedDownloadOrigin: (u: string) => new URL(u).origin === new URL(url).origin };
      const offer = { kind: "download" as const, path: join(f.models, "installed.bin"), url,
        model: { id: "owned-fixture", file: "installed.bin", sizeMb: 1, sizeBytes: bytes.length, sha256: digest, note: "test" } };
      const verifyPrivateDirectory = async (path: string) => (await lstat(path)).isDirectory() && relative(path, await realpath(path)) === "";
      const valid = join(f.scratch, "valid"); await mkdir(valid);
      expect(await downloadMediaModel(offer, ctx.signal, policy, f.project, verifyPrivateDirectory)).toBe(await realpath(offer.path));
      expect(await readdir(valid)).toEqual([]); expect((await lstat(offer.path)).size).toBe(bytes.length); expect(requests).toBe(1);
      const invalid = join(f.scratch, "bad-hash"); await mkdir(invalid);
      await expect(downloadMediaModel({ ...offer, path: join(f.models, "bad.bin"), model: { ...offer.model, sha256: "0".repeat(64) } }, ctx.signal, policy, f.project, verifyPrivateDirectory)).rejects.toThrow();
      expect(await readdir(invalid)).toEqual([]); expect(await readdir(f.models)).toEqual(["installed.bin"]); expect(requests).toBe(2);
      const oversize = join(f.scratch, "oversize"); await mkdir(oversize);
      await expect(downloadMediaModel({ ...offer, path: join(f.models, "large.bin"), model: { ...offer.model, sizeBytes: bytes.length - 1 } }, ctx.signal, policy, f.project, verifyPrivateDirectory)).rejects.toThrow();
      expect(await readdir(oversize)).toEqual([]); expect(requests).toBe(3);
      const offline = join(f.scratch, "offline"); await mkdir(offline);
      await expect(downloadMediaModel(offer, ctx.signal, { ...policy, networkAllowed: () => false }, f.project, verifyPrivateDirectory)).rejects.toThrow();
      expect(requests).toBe(3); expect(await readdir(offline)).toEqual([]); expect(await readdir(f.models)).toEqual(["installed.bin"]);
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });
});

function ownWav(): Buffer {
  const samples = 16000, bytes = Buffer.alloc(44 + samples * 2);
  bytes.write("RIFF"); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(samples * 2, 40); return bytes;
}
function residualProcesses(folder: string): number {
  if (process.platform === "win32") {
    const output = execFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", "$n=$env:ATOMIC_AGENT_MEDIA_FIXTURE_DIR; @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($n) }).Count"],
      { encoding: "utf8", windowsHide: true, env: { ...process.env, ATOMIC_AGENT_MEDIA_FIXTURE_DIR: folder } });
    return Number(output.trim());
  }
  return execFileSync("ps", ["-eo", "args="], { encoding: "utf8" }).split("\n").filter(line => line.includes(folder)).length;
}
describe.skipIf(!e2e)("local audio native E2E (ATOMIC_AGENT_MEDIA_TEXT_E2E=1)", () => {
  it("20 real ffmpeg/whisper runs, installed model only, no request, no private copies", async context => {
    const whisper = resolveWhisperBinary(), ffmpeg = resolveFfmpegBinary();
    const model = process.env.ATOMIC_AGENT_WHISPER_MODEL ? resolveWhisperModel(tmpdir(), undefined) : { kind: "error" as const, reason: "no installed test model explicitly selected" };
    if (!whisper.found || !ffmpeg.found || model.kind !== "ready") {
      console.info("NON ESEGUITA: whisper.cpp, ffmpeg o modello locale esplicito non disponibili."); context.skip(); return;
    }
    const f = await fixture(); const input = join(f.project, "owned silence.wav"); await writeFile(input, ownWav());
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      for (let round = 0; round < 20; round++) {
        const gate = new ApprovalGate({ emit: req => { gate.resolve({ approvalId: req.approvalId, approved: true }); } });
        const result = await consumeMediaText(relative(f.project, input), { sessionId: "e2e", workingDir: f.project, signal: new AbortController().signal, stepIndex: 0 }, {
          approvals: gate, checkRead: createReadTargetCheck({ grantedDirs: () => [], readScope: () => "working-dir", approvals: { approvals: gate, approvalRequired: true } }),
          readRoots: () => [f.project], protectedInputs: () => [], maskOutput: value => value,
          privateTemp: { path: f.scratch, verify: async path => relative(path, await realpath(path)) === "" && (await lstat(path)).isDirectory() },
          resolveModel: () => model, resolveBinaries: () => ({ whisper: whisper.path, ffmpeg: ffmpeg.path }), networkAllowed: () => false, allowedDownloadOrigin: () => false,
        });
        expect(result.status).toBe("ok"); expect(await readdir(f.scratch)).toEqual([]); expect(residualProcesses(f.scratch)).toBe(0);
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally { fetch.mockRestore(); }
  }, 120_000);
});

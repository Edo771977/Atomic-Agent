/** Every real filesystem/process/network test is opt-in. No personal recordings. */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { execFileSync, type ChildProcess } from "node:child_process";
import { channel } from "node:diagnostics_channel";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, lstat, realpath, symlink, utimes } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as configs from "../../../config/index.js";
import { createEmptySessionState } from "../../../session/index.js";
import { createRuntimeMediaTextConsumer } from "../../../runtime/composition/runtime-tool-catalog.js";
import { createRuntimeTurnService, prepareRuntimeTurnState, type RuntimeTurnDependencies } from "../../../runtime/composition/runtime-turn-service.js";
import { mediaTextDirectories, removeOldMediaModelStages } from "../../../runtime/media-text-directories.js";
import { TurnController } from "../../../runtime/turn-controller.js";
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


it.runIf(host)("20 private staging downloads and crash cleanup checks on the host", async () => {
  const removeAfter = new Date(Date.now() - 3_600_001);
  const bytes = Buffer.from("own allowlisted model transfer fixture");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.writeHead(200, { "content-length": bytes.length });
    res.end(bytes);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("No fixture port");
    const url = "http://127.0.0.1:" + address.port + "/model";
    const policy = { networkAllowed: () => true, allowedDownloadOrigin: (value: string) => new URL(value).origin === new URL(url).origin };
    for (let round = 1; round <= 20; round++) {
      const f = await fixture();
      const abandoned = join(f.models, ".media-model-abandoned");
      const recent = join(f.models, ".media-model-recent");
      const link = join(f.models, ".media-model-link");
      const outside = join(f.scratch, ".media-model-outside");
      await mkdir(abandoned);
      await mkdir(recent);
      await writeFile(outside, "keep outside");
      await symlink(f.scratch, link, process.platform === "win32" ? "junction" : "dir");
      await utimes(abandoned, removeAfter, removeAfter);
      const signal = new AbortController().signal;
      await removeOldMediaModelStages(f.models, f.project, signal);
      expect((await readdir(f.models)).sort()).toEqual([".media-model-link", ".media-model-recent"]);
      expect((await lstat(link)).isSymbolicLink()).toBe(true);
      expect(await readFile(outside, "utf8")).toBe("keep outside");

      const d = mediaTextDirectories(f.scratch, f.models, f.project, signal);
      const root = await d.prepare();
      const request = await mkdtemp(join(root, "media-request-"));
      expect(await d.verify(request)).toBe(true);
      expect(await d.verify(f.models)).toBe(false);
      await d.prepareDownload();
      const path = join(f.models, "installed.bin");
      await expect(downloadMediaModel({ kind: "download", path, url,
        model: { id: "fixture", file: "installed.bin", sizeMb: 1, sizeBytes: bytes.length, sha256, note: "test" } },
      signal, policy, f.project, d.verify)).resolves.toBe(join(await realpath(f.models), "installed.bin"));
      expect(requests, "one request per approved transfer").toBe(round);
      expect(await readFile(path)).toEqual(bytes);
      expect((await readdir(f.models)).sort()).toEqual([".media-model-link", ".media-model-recent", "installed.bin"]);
      await d.clean();
      expect(await readdir(f.scratch)).toEqual([".media-model-outside"]);
    }
    expect(requests).toBe(20);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 120_000);

it.runIf(e2e)("20 native turns through /media-text with installed ffmpeg and whisper.cpp", async context => {
  const config = configs.loadConfig();
  const whisper = resolveWhisperBinary(), ffmpeg = resolveFfmpegBinary();
  const installed = resolveWhisperModel(config.paths.localModelsDataDir, undefined);
  if (!whisper.found || !ffmpeg.found || installed.kind !== "ready") {
    console.info("NON ESEGUITA (runtime): ffmpeg, whisper.cpp o un modello installato non disponibili.");
    context.skip();
    return;
  }
  const f = await fixture();
  config.tools.mediaText = { enabled: true };
  config.paths.stateDir = f.scratch;
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(config);
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    const gate = new ApprovalGate({ level: 5, emit: req => { gate.resolve({ approvalId: req.approvalId, approved: true }); } });
    const row = createEmptySessionState({ id: "media-runtime-host", workingDir: f.project });
    const store = { load: () => row, beginTurn: () => true, releaseTurn: () => true, save: vi.fn() };
    const controller = new TurnController();
    const service = createRuntimeTurnService(config, {
      mediaTextConsumer: () => createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []),
      scenarioApprovals: gate,
      sessions: { sessionStore: store, turnContext: new AsyncLocalStorage(), turnRequests: new Map() },
      execution: { turnController: controller }, inference: {}, traces: {}, telemetry: {},
      state: prepareRuntimeTurnState(), lifecycle: { isShutdown: () => false }, logger: {},
    } as unknown as RuntimeTurnDependencies);
    const file = "sub/voce città.wav";
    await mkdir(join(f.project, "sub"));
    await writeFile(join(f.project, file), ownWav());
    for (let round = 0; round < 20; round++) {
      const result = await service.runMediaText(row, file, new AbortController().signal);
      expect(result).toMatchObject({ status: "ok", mode: "locale", untrusted: true, file });
      expect(await readdir(f.scratch)).toEqual([]);
      expect(residualProcesses(f.scratch)).toBe(0);
    }
    expect(store.save).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); live.mockRestore(); }
}, 120_000);

const times: number[] = [];
// Extra Linux matrix only. Select the installed language set outside the test.
const expectedLanguages = process.env.ATOMIC_AGENT_MEDIA_TEXT_OCR_LANGUAGES;
function observeRecognition<T>(run: (signal: AbortSignal) => Promise<T>): Promise<{result: T; duration: number}>;
function observeRecognition<T>(run: (signal: AbortSignal) => Promise<T>, delay: number): Promise<undefined>;
async function observeRecognition<T>(run: (signal: AbortSignal) => Promise<T>, delay?: number) {
  const controller = new AbortController();
  const events = channel("child_process");
  let engine: ChildProcess | undefined, timer: ReturnType<typeof setTimeout> | undefined, duration = 0;
  const listener = (event: unknown) => {
    const child = (event as { process: ChildProcess }).process;
    child.once("spawn", () => {
      if (!child.spawnargs.includes("stdout") || !child.spawnargs.includes("-l")) return;
      engine = child;
      const start = performance.now();
      child.once("close", () => { duration = performance.now() - start; });
      if (delay !== undefined) timer = setTimeout(() => controller.abort(), delay);
    });
  };
  events.subscribe(listener);
  try {
    const pending = run(controller.signal);
    if (delay === undefined) {
      const result = await pending;
      expect(duration).toBeGreaterThan(0);
      return { result, duration };
    }
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(engine?.signalCode).toBe("SIGKILL");
    expect(() => process.kill(engine!.pid!, 0)).toThrow(/ESRCH/);
    return undefined;
  } finally {
    clearTimeout(timer);
    events.unsubscribe(listener);
  }
}

it.runIf(e2e).for(Array.from({ length: 20 }, (_, i) => i + 1))("OCR native: synthetic PNG and JPEG, round %i", { timeout: 30_000 }, async (round, context) => {
  const { resolveTesseract } = await import("../../../runtime/media-text-consumer.js");
  const f = await fixture();
  if (!resolveTesseract(f.project, f.scratch)) {
    console.info("NON ESEGUITA: Tesseract non disponibile.");
    context.skip(); return;
  }
  const canvasPackage = "@napi-rs/canvas"; // Optional dependency of the full install, loaded only in this opt-in test.
  const { createCanvas } = await import(canvasPackage);
  const config = configs.loadConfig();
  config.tools.mediaText = { enabled: true };
  config.paths.stateDir = f.scratch;
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(config);
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    const gate = new ApprovalGate({ level: 5, emit: req => { gate.resolve({ approvalId: req.approvalId, approved: true }); } });
    const row = createEmptySessionState({ id: "media-runtime-host", workingDir: f.project });
    const store = { load: () => row, beginTurn: () => true, releaseTurn: () => true, save: vi.fn() };
    const controller = new TurnController();
    const service = createRuntimeTurnService(config, {
      mediaTextConsumer: () => createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []),
      scenarioApprovals: gate,
      sessions: { sessionStore: store, turnContext: new AsyncLocalStorage(), turnRequests: new Map() },
      execution: { turnController: controller }, inference: {}, traces: {}, telemetry: {},
      state: prepareRuntimeTurnState(), lifecycle: { isShutdown: () => false }, logger: {},
    } as unknown as RuntimeTurnDependencies);
    const lines = ["Testo italiano per il progetto", "English text for the project"];
    const expected = lines.join(" ").toLowerCase();
    const canvas = createCanvas(1200, 320), pen = canvas.getContext("2d");
    pen.fillStyle = "white"; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "black"; pen.font = "52px sans-serif";
    lines.forEach((line, i) => pen.fillText(line, 60, 110 + i * 95));
    await mkdir(join(f.project, "sub"));
    for (const ext of ["png", "jpeg"] as const) {
      const file = "sub/città & project." + ext;
      let data = ext === "png" ? canvas.toBuffer("image/png") : canvas.toBuffer("image/jpeg", 95);
      if (ext === "jpeg") {
        if (round === 1) data = Buffer.concat([data, Buffer.from("SEFH metadata SEFT")]);
        if (round === 2) data = Buffer.concat([data.subarray(0, 2), Buffer.from("ffe200064d504600", "hex"), data.subarray(2), data]);
        if (round === 3) data = Buffer.concat([data, Buffer.from("000000106674797069736f6d00000000", "hex")]);
      }
      await writeFile(join(f.project, file), data);
      const start = performance.now();
      const run = (signal: AbortSignal) => service.runMediaText(row, file, signal);
      const cancel = process.platform === "linux" && expectedLanguages && ext === "jpeg";
      const { result, duration } = cancel ? await observeRecognition(run)
        : { result: await run(new AbortController().signal), duration: 0 };
      const elapsed = performance.now() - start;
      expect(result, result.reason).toMatchObject({ status: "ok", file, untrusted: true, image: { width: 1200, height: 320 } });
      const actual = result.text!.split("\n").slice(2, -1).join(" ").trim().toLowerCase().replace(/\s+/g, " ");
      expect(actual).toBe(expected);
      times.push(elapsed);
      expect(await readdir(f.scratch)).toEqual([]);
      if (process.platform === "linux" && expectedLanguages) {
        expect(result.image?.languages).toBe(expectedLanguages);
        expect(residualProcesses(f.scratch)).toBe(0);
        if (cancel) {
          await observeRecognition(run, duration / 2);
          expect(await readdir(f.scratch)).toEqual([]);
        }
      }
    }
    expect(residualProcesses(f.scratch)).toBe(0);
    expect(store.save).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
    if (times.length === 40) {
      times.sort((a, b) => a - b);
      console.info("OCR 40/40, normalized exact match, residuals 0", { p50ms: times[19], p95ms: times[37] });
    }
  } finally { fetch.mockRestore(); live.mockRestore(); }
});

const languageSamples = [
  ["fra", "La façade de l’école est déjà rénovée."],
  ["deu", "Grüße aus München für die Straße."],
  ["chi_sim", "这是一个中文测试"],
  ["fra+eng", "École française et café. English project notes."],
] as const;

function characterErrors(reference: string, actual: string): number {
  let row = Array.from({ length: actual.length + 1 }, (_, i) => i);
  for (const letter of reference) {
    const next = [row[0]! + 1];
    for (let i = 0; i < actual.length; i++) {
      next.push(Math.min(next[i]! + 1, row[i + 1]! + 1, row[i]! + Number(letter !== actual[i])));
    }
    row = next;
  }
  return row[actual.length]!;
}

// Host-only. Install all requested data and a simplified Chinese font first.
describe.runIf(e2e)("explicit OCR native", () => {
  for (const [languages, reference] of languageSamples) {
    it.each(Array.from({ length: 20 }, (_, i) => i + 1))(languages + " round %i", { timeout: 30_000 }, async round => {
      const f = await fixture();
      const canvasPackage = "@napi-rs/canvas";
      const { createCanvas, GlobalFonts } = await import(canvasPackage);
      if (process.env.ATOMIC_AGENT_MEDIA_TEXT_CJK_FONT) {
        GlobalFonts.registerFromPath(process.env.ATOMIC_AGENT_MEDIA_TEXT_CJK_FONT, "Fixture CJK");
      }
      const canvas = createCanvas(1600, 180), pen = canvas.getContext("2d");
      pen.fillStyle = "white"; pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.fillStyle = "black";
      pen.font = languages === "chi_sim" ? '54px "Fixture CJK", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif' : "50px sans-serif";
      pen.fillText(reference, 50, 105);
      const file = round % 2 ? "città projet.png" : "città projet.jpg";
      await writeFile(join(f.project, file), round % 2 ? canvas.toBuffer("image/png") : canvas.toBuffer("image/jpeg", 95));
      const config = configs.loadConfig();
      config.paths.stateDir = f.scratch;
      config.tools.mediaText = { enabled: true };
      const live = vi.spyOn(configs, "getConfig").mockReturnValue(config);
      const gate = new ApprovalGate({ emit: req => { gate.resolve({ approvalId: req.approvalId, approved: true }); } });
      const consumer = createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []);
      const events = channel("child_process");
      let peakKiB = 0;
      const listener = (event: unknown) => {
        const child = (event as { process: ChildProcess }).process;
        child.once("spawn", () => {
          if (process.platform !== "linux" || !child.spawnargs.includes("-l")) return;
          const timer = setInterval(async () => {
            const status = await readFile("/proc/" + child.pid + "/status", "utf8").catch(() => "");
            peakKiB = Math.max(peakKiB, Number(/VmHWM:\s+(\d+)/.exec(status)?.[1] ?? 0));
          }, 2);
          child.once("close", () => clearInterval(timer));
        });
      };
      events.subscribe(listener);
      try {
        const start = performance.now();
        const result = await consumer.execute(file, { sessionId: "host", workingDir: f.project, stepIndex: 0, signal: new AbortController().signal }, languages);
        const ms = performance.now() - start;
        expect(result, result.reason).toMatchObject({ status: "ok", image: { languages }, untrusted: true });
        const actual = result.text!.split("\n").slice(2, -1).join(" ").trim().normalize("NFC");
        const errors = characterErrors(reference, actual);
        expect(errors).toBeLessThan(reference.length);
        expect(await readdir(f.scratch)).toEqual([]);
        expect(residualProcesses(f.scratch)).toBe(0);
        console.info("OCR-METRIC " + JSON.stringify({ languages, round, ms, peakKiB: peakKiB || null, errors, chars: reference.length }));
      } finally { events.unsubscribe(listener); live.mockRestore(); }
    });
  }
});

// Supply a readable English traineddata file. The private test code must be
// absent from the system inventory, even on multilingual hosts.
it.runIf(e2e && !!process.env.ATOMIC_AGENT_MEDIA_TEXT_TEST_DATA).each(
  Array.from({ length: 20 }, (_, i) => i + 1),
)("custom OCR directory round %i", { timeout: 30_000 }, async () => {
  const f = await fixture(), data = join(f.dir, "custom languages");
  const config = configs.loadConfig();
  config.paths.stateDir = f.scratch;
  config.tools.mediaText = { enabled: true };
  const gate = new ApprovalGate({ emit: req => { gate.resolve({ approvalId: req.approvalId, approved: true }); } });
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(config);
  try {
    vi.stubEnv("TESSDATA_PREFIX", undefined);
    expect(execFileSync("tesseract", ["--list-langs"], { encoding: "utf8" }).split(/\\s+/)).not.toContain("qaa");
    await mkdir(data);
    await writeFile(join(data, "qaa.traineddata"), await readFile(process.env.ATOMIC_AGENT_MEDIA_TEXT_TEST_DATA!));
    vi.stubEnv("TESSDATA_PREFIX", data);
    const canvasPackage = "@napi-rs/canvas";
    const canvas = (await import(canvasPackage)).createCanvas(900, 180), pen = canvas.getContext("2d");
    pen.fillStyle = "white"; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "black"; pen.font = "50px sans-serif"; pen.fillText("Project notes", 50, 105);
    await writeFile(join(f.project, "scan.png"), canvas.toBuffer("image/png"));
    const consumer = createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []);
    const result = await consumer.execute("scan.png", { sessionId: "host", workingDir: f.project, stepIndex: 0, signal: new AbortController().signal }, "qaa");
    expect(result, result.reason).toMatchObject({ status: "ok", image: { languages: "qaa" } });
    expect(result.text).toContain("Project notes");
    expect(await readdir(f.scratch)).toEqual([]);
  } finally { live.mockRestore(); vi.unstubAllEnvs(); }
});

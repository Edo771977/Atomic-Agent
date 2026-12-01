import { spawn, type ChildProcessByStdio } from "node:child_process";
import { posix, win32 } from "node:path";
import type { Readable } from "node:stream";

/**
 * Running the sherpa-onnx diarizer (ATO-2514) on a 16 kHz mono WAV.
 *
 * `sherpa-onnx-offline-speaker-diarization --segmentation.pyannote-model=…
 * --embedding.model=… [--clustering.num-clusters=N |
 * --clustering.cluster-threshold=T] <wav>` prints its config, `Started`,
 * then one line per speech turn, `0.318 -- 6.865 speaker_00`, on stdout
 * (sherpa-onnx/csrc/offline-speaker-diarization-result.cc), and
 * `progress 12.50%` lines on stderr. No shell; the libraries are found
 * beside the CLI (`../lib`) through the loader path of each OS.
 */

export interface SpeakerSpan {
  start: number;
  end: number;
  /** 0-based, in the order the diarizer numbered them. */
  speaker: number;
}

export interface DiarizeArgsInput {
  segmentation: string;
  embedding: string;
  wav: string;
  /** The number of speakers when known; otherwise the threshold decides. */
  speakers?: number;
  /** Larger means fewer speakers. Upstream's default is 0.5. */
  threshold?: number;
}

const LINE = /^\s*(\d+(?:\.\d+)?)\s+--\s+(\d+(?:\.\d+)?)\s+speaker_(\d+)\b/;
const PROGRESS = /^progress\s+(\d+(?:\.\d+)?)%/;

/** Every `start -- end speaker_NN` line of the CLI's output, in time order. */
export function parseDiarizeOutput(stdout: string): SpeakerSpan[] {
  const out: SpeakerSpan[] = [];
  for (const line of String(stdout || "").split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (!m) continue;
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (!Number.isFinite(end) || !(end > start) || !Number.isSafeInteger(Number(m[3]))) continue;
    out.push({ start, end, speaker: Number(m[3]) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** `progress 37.50%` → 0.375; anything else → null. */
export function parseDiarizeProgress(line: string): number | null {
  const m = PROGRESS.exec(String(line || "").trim());
  return m ? Math.min(1, Number(m[1]) / 100) : null;
}

export function diarizeArgs(o: DiarizeArgsInput): string[] {
  const args = [`--segmentation.pyannote-model=${o.segmentation}`, `--embedding.model=${o.embedding}`];
  if (o.speakers !== undefined && Number.isInteger(o.speakers) && o.speakers > 0 && o.speakers <= 20) {
    args.push(`--clustering.num-clusters=${o.speakers}`);
  } else if (o.threshold !== undefined && Number.isFinite(o.threshold) && o.threshold > 0 && o.threshold < 2) {
    args.push(`--clustering.cluster-threshold=${o.threshold}`);
  }
  args.push(o.wav);
  return args;
}

/** Only the installed libraries and operating-system runtime are visible to the native child. */
export function diarizeEnv(binary: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const path = platform === "win32" ? win32 : posix;
  const bin = path.normalize(path.dirname(binary));
  const lib = path.join(path.dirname(bin), "lib");
  if (platform === "win32") {
    const system = env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows";
    return { SystemRoot: system, Path: [bin, lib, win32.join(system, "System32")].join(";") };
  }
  return { PATH: "/usr/bin:/bin", LC_ALL: "C", [platform === "darwin" ? "DYLD_LIBRARY_PATH" : "LD_LIBRARY_PATH"]: [bin, lib].join(":") };
}

export interface DiarizeRunResult {
  ok: boolean;
  spans: SpeakerSpan[];
  error?: string;
}

export interface DiarizeRunOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

/** One run of the CLI; never throws. */
export function runDiarize(binary: string, input: DiarizeArgsInput, opts: DiarizeRunOptions = {}): Promise<DiarizeRunResult> {
  const platform = opts.platform ?? process.platform;
  const fail = (error: string): DiarizeRunResult => ({ ok: false, spans: [], error });
  if (opts.signal?.aborted) return Promise.resolve(fail("cancelled"));
  return new Promise(resolve => {
    let child: ChildProcessByStdio<null, Readable, Readable>;
    try {
      child = spawn(binary, diarizeArgs(input), {
        env: diarizeEnv(binary, platform, opts.env ?? process.env),
        cwd: (platform === "win32" ? win32 : posix).dirname(binary),
        stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
      });
    } catch { resolve(fail("could not start the diarizer")); return; }
    let stdout = "", pending = "", seen = 0, settled = false;
    const finish = (result: DiarizeRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const stop = (reason: string) => {
      if (settled) return;
      child.kill("SIGKILL");
      finish(fail(reason));
    };
    const onAbort = () => stop("cancelled");
    const timer = setTimeout(() => stop("diarization timed out"), Math.min(opts.timeoutMs ?? 300_000, 300_000));
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const bounded = (chunk: Buffer) => {
      seen += chunk.byteLength;
      if (seen > 1024 * 1024) stop("diarizer output exceeded its limit");
      return !settled;
    };
    child.stdout.on("data", (chunk: Buffer) => { if (bounded(chunk)) stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => {
      if (!bounded(chunk)) return;
      const lines = (pending + chunk.toString("utf8")).split("\n");
      pending = lines.pop() ?? "";
      if (pending.length > 16_384) { stop("diarizer output exceeded its limit"); return; }
      for (const line of lines) {
        const progress = parseDiarizeProgress(line);
        if (progress !== null) opts.onProgress?.(progress);
      }
    });
    child.on("error", () => finish(fail("could not run the diarizer")));
    child.on("close", code => finish(code === 0 ? { ok: true, spans: parseDiarizeOutput(stdout) } : fail("the diarizer did not complete")));
    if (opts.signal?.aborted) onAbort();
  });
}

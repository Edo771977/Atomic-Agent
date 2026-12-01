import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { diarizeCommand, diarizeInstalled, type DiarizeCommandDeps } from "./diarize-command.js";
import * as installer from "../tools/audio/diarize-install.js";
import { DIARIZE_MODELS, diarizeModelPath, managedDiarizeBinary } from "../tools/audio/diarize-release.js";

let data: string;
beforeEach(() => { data = mkdtempSync(join(tmpdir(), "diarize-cmd-")); });
afterEach(() => { vi.restoreAllMocks(); rmSync(data, { recursive: true, force: true }); });

function cmd(args: string[], extra: Partial<DiarizeCommandDeps> = {}) {
  const lines: string[] = [];
  const signal = new AbortController().signal;
  const run = diarizeCommand(args, { write: (t) => lines.push(t), dataDir: () => data, platform: "linux", arch: "x64", signal, ...extra });
  return run.then((code) => ({ code, out: lines.join(""), json: lines.join("").trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { text: l }; } }) }));
}

/** What a finished install leaves: the CLI and both models at full size (sparse files). */
function installed() {
  const bin = managedDiarizeBinary(data, "linux");
  mkdirSync(dirname(bin), { recursive: true });
  writeFileSync(bin, "");
  for (const m of DIARIZE_MODELS) {
    const p = diarizeModelPath(data, m);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, "");
    truncateSync(p, m.sizeBytes);
  }
}

function pcm(samples: number): Buffer {
  const size = samples * 2;
  const bytes = Buffer.alloc(44 + size);
  bytes.write("RIFF"); bytes.writeUInt32LE(36 + size, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36);
  bytes.writeUInt32LE(size, 40);
  return bytes;
}

describe("atomic-agent diarize (ATO-2514)", () => {
  it("status says it is not installed and what the first use downloads", async () => {
    const r = await cmd(["status", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json[0]).toMatchObject({ type: "status", installed: false, supported: true, release: "v1.13.8" });
    expect(r.json[0].downloadBytes).toBeGreaterThan(50_000_000);
  });

  it("install downloads the engine and both models with progress, then status says installed", async () => {
    vi.spyOn(installer, "installDiarizeEngine").mockImplementation(async (_root, asset, platform, opts) => {
      installed();
      opts.onProgress?.({ item: "engine", transferred: asset.sizeBytes, total: asset.sizeBytes });
      return managedDiarizeBinary(data, platform);
    });
    const model = vi.spyOn(installer, "installDiarizeModel").mockResolvedValue("installed");
    const r = await cmd(["install", "--json"]);
    expect(model.mock.calls.map(call => call[1].role)).toEqual(["segmentation", "embedding"]);
    expect(r.code).toBe(0);
    expect(r.json.filter((e) => e.type === "progress").length).toBeGreaterThan(0);
    expect(r.json.at(-1)).toMatchObject({ type: "done" });
    expect(diarizeInstalled(data, "linux")).toBe(true);
  });

  it("run refuses before install, and reads the speaker turns after", async () => {
    expect((await cmd(["run", "/t/a.wav", "--json"])).json[0]).toMatchObject({ type: "error", code: "not-installed" });
    installed();
    const input = join(data, "fixture.wav"), bytes = pcm(10);
    writeFileSync(input, bytes);
    const run = vi.fn<NonNullable<DiarizeCommandDeps["run"]>>(async (_bin, args) => {
      expect(readFileSync(args.wav)).toEqual(bytes);
      expect(args.wav).not.toBe(input);
      return { ok: true, spans: [{ start: 0, end: 2, speaker: 0 }, { start: 2.5, end: 4, speaker: 1 }] };
    });
    const r = await cmd(["run", "--speakers", "2", input, "--json"], { run, verify: async () => true,
      admission: () => ({ cwd: data, scope: "working-dir", secrets: { stateDir: data, files: [] } }) });
    expect(r.code).toBe(0);
    expect(r.json.at(-1)).toMatchObject({ type: "done", speakers: 2 });
    expect(run.mock.calls[0]?.[1].speakers).toBe(2);
    expect(existsSync(run.mock.calls[0]![1].wav)).toBe(false);
  });

  it("refuses a bad speaker count and an unknown sub-command", async () => {
    expect((await cmd(["run", "/t/a.wav", "--speakers", "0"])).code).toBe(2);
    expect((await cmd(["frobnicate"])).code).toBe(2);
  });
});

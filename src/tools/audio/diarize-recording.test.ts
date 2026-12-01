import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareDiarizeRecording } from "./diarize-recording.js";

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

describe("diarization PCM admission", () => {
  let root: string, cwd: string, sibling: string;
  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "diarize-wav-")));
    cwd = join(root, "project"); sibling = join(root, "other");
    mkdirSync(cwd); mkdirSync(sibling);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const admission = () => ({ cwd, scope: "working-dir" as const, secrets: { stateDir: sibling, files: [join(cwd, ".env")] }, signal: new AbortController().signal });
  it("uses a private snapshot of a regular PCM recording and removes it", async () => {
    const input = join(cwd, "audio.wav"), original = pcm(40);
    writeFileSync(input, original);
    const prepared = await prepareDiarizeRecording(input, admission());
    try {
      expect(prepared.path).not.toBe(input);
      writeFileSync(input, pcm(2));
      expect(readFileSync(prepared.path)).toEqual(original);
    } finally { await prepared.release(); }
    expect(existsSync(prepared.path)).toBe(false);
  });
  it("refuses a protected target and a junction outside the working folder", async () => {
    writeFileSync(join(cwd, ".env"), pcm(40));
    writeFileSync(join(sibling, "audio.wav"), pcm(40));
    symlinkSync(sibling, join(cwd, "alias"), "junction");
    for (const input of [join(cwd, ".env"), join(cwd, "alias", "audio.wav")]) {
      await expect(prepareDiarizeRecording(input, admission())).rejects.toThrow();
    }
  });
  it("checks data length, PCM format, bytes and duration independently", async () => {
    const input = join(cwd, "fixture.wav");
    writeFileSync(input, pcm(16001));
    await expect(prepareDiarizeRecording(input, { ...admission(), maxSeconds: 1 })).rejects.toThrow();
    await expect(prepareDiarizeRecording(input, { ...admission(), maxBytes: 44 })).rejects.toThrow();
    const bad = pcm(5); bad.writeUInt32LE(44100, 24);
    writeFileSync(input, bad);
    await expect(prepareDiarizeRecording(input, admission())).rejects.toThrow();
    writeFileSync(input, pcm(5).subarray(0, 48));
    await expect(prepareDiarizeRecording(input, admission())).rejects.toThrow();
  });
});

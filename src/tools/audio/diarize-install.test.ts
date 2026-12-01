import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { DIARIZE_MEMBERS } from "./diarize-members.js";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installDiarizeEngine, installDiarizeModel, type DiarizeInstallDeps } from "./diarize-install.js";
import { DIARIZE_MODELS, diarizeAssetFor, diarizeDir, managedDiarizeBinary, managedDiarizeDir } from "./diarize-release.js";

let data: string;
beforeEach(() => { data = mkdtempSync(join(tmpdir(), "diarize-inst-")); });
afterEach(() => { rmSync(data, { recursive: true, force: true }); });

const raw = Buffer.from("inert");
const pin = { sizeBytes: raw.length, sha256: createHash("sha256").update(raw).digest("hex") };
const asset = { ...diarizeAssetFor("linux", "x64")!, ...pin };
const models = DIARIZE_MODELS.map(m => ({ ...m, ...pin }));
const signal = new AbortController().signal;

function fakeNet(o: { badHash?: boolean } = {}): DiarizeInstallDeps & { urls: string[] } {
  const urls: string[] = [];
  return {
    urls, members: [
      ["bin/sherpa-onnx-offline-speaker-diarization", raw.length, pin.sha256],
      ["lib/libonnxruntime.so", raw.length, pin.sha256],
    ],
    download: async (url, dest, opts) => {
      urls.push(url);
      writeFileSync(dest, o.badHash ? Buffer.alloc(raw.length) : raw);
      opts.onProgress(raw.length, raw.length);
    },
    readMember: async () => raw,
  };
}

describe("diarizer first-use download (ATO-2514)", () => {
  it("downloads, checks, unpacks into bin/ and lib/, and keeps only the diarizer", async () => {
    const net = fakeNet();
    const bin = await installDiarizeEngine(data, asset, "linux", { signal, deps: net });
    expect(bin).toBe(realpathSync.native(managedDiarizeBinary(data, "linux")));
    expect(existsSync(bin)).toBe(true);
    expect(existsSync(join(managedDiarizeDir(data), "lib", "libonnxruntime.so"))).toBe(true);
    expect(readdirSync(join(managedDiarizeDir(data), "bin"))).toEqual(["sherpa-onnx-offline-speaker-diarization"]);
    expect(net.urls).toEqual([`https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/${asset.name}`]);
    // The archive is gone, and a second call downloads nothing.
    expect(readdirSync(join(diarizeDir(data), "bin"))).toEqual(["v1.13.8"]);
    await installDiarizeEngine(data, asset, "linux", { signal, deps: net });
    expect(net.urls).toHaveLength(1);
  });

  it("throws a download away when its digest does not match, and installs nothing", async () => {
    await expect(installDiarizeEngine(data, asset, "linux", { signal, deps: fakeNet({ badHash: true }) })).rejects.toThrow(/SHA-256/);
    expect(existsSync(managedDiarizeBinary(data, "linux"))).toBe(false);
    await expect(installDiarizeModel(data, models[0]!, { signal, deps: fakeNet({ badHash: true }) })).rejects.toThrow(/SHA-256/);
    expect(readdirSync(diarizeDir(data)).filter((n) => n.endsWith(".onnx"))).toEqual([]);
  });

  it("renames a model into place only after the check", async () => {
    const seen: string[] = [];
    const net = fakeNet();
    const path = await installDiarizeModel(data, models[1]!, { signal, deps: net, onProgress: (p) => seen.push(p.item) });
    expect(path).toBe(realpathSync.native(join(diarizeDir(data), DIARIZE_MODELS[1]!.file)));
    expect(existsSync(path)).toBe(true);
    expect(existsSync(`${path}.download`)).toBe(false);
    expect(seen).toEqual(["embedding"]);
  });

  it("keeps the libraries and the Windows CLI, drops the other example tools", () => {
    for (const [assetName, manifest] of Object.entries(DIARIZE_MEMBERS)) {
      const binaries = manifest.map(([path]) => path).filter(path => path.startsWith("bin/"));
      expect(binaries.filter(path => !path.endsWith(".dll"))).toEqual([
        "bin/sherpa-onnx-offline-speaker-diarization" + (assetName.includes("win-") && !assetName.includes("darwin-") ? ".exe" : ""),
      ]);
      expect(manifest.some(([path]) => path.includes("onnxruntime"))).toBe(true);
    }
  });
});

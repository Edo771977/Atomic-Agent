import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { installedPlacementBuild } from "./core-moe-backend.js";
import { CORE_VERSION, coreBinary, coreVersionDir } from "./core-state.js";

const binaryName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
export function stagePlacementBackend(dataDir: string, version: string = CORE_VERSION, variant = "local-cuda", verified = true) {
  const versionDir = coreVersionDir(dataDir, version);
  const binary = join(versionDir, "data", "llamacpp", "backends", "b9001", variant, "build", "bin", binaryName);
  mkdirSync(dirname(binary), { recursive: true });
  writeFileSync(binary, "inert synthetic bytes, not a backend build");
  const coreData = "synthetic controller fixture";
  writeFileSync(coreBinary(dataDir, version), coreData);
  writeFileSync(join(versionDir, "verified.json"), JSON.stringify({
    version, sha256: createHash("sha256").update(coreData).digest("hex"),
  }));
  writeFileSync(join(versionDir, "backend.json"), JSON.stringify({
    coreVersion: version, provider: "llamacpp", binary,
    version: "b9001", backend: variant, ...(verified ? { placementBuild: installedPlacementBuild(binary) } : {}), installedAt: "2026-11-01T00:00:00Z",
  }));
}

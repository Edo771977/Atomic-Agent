import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { isCoreInstalled } from "./core-install.js";
import { coreVersionDir, readCoreBackend } from "./core-state.js";

/** Only Core's selected, installed llama.cpp build can receive an expert placement. */
export function cpuMoeBackendIdentity(dataDir: string, backend = readCoreBackend(dataDir)): string | null {
  if (!backend || backend.provider !== "llamacpp" || !isCoreInstalled(dataDir, backend.coreVersion)) return null;
  if (![backend.version, backend.backend].every(value => typeof value === "string" && /^[\w.-]+$/.test(value) && value !== "." && value !== "..")) return null;
  const target = backend.backend.toLowerCase().split(/[-_]/);
  if ((target.includes("macos") && process.platform !== "darwin") ||
      (target.includes("linux") && process.platform !== "linux") ||
      (target.some(part => part === "windows" || part === "win") && process.platform !== "win32") ||
      (target.some(part => part === "arm64" || part === "aarch64") && process.arch !== "arm64") ||
      (target.includes("x64") && process.arch !== "x64")) return null;
  try {
    const versionRoot = realpathSync.native(coreVersionDir(dataDir, backend.coreVersion));
    const build = join("data", "llamacpp", "backends", backend.version, backend.backend);
    const binary = realpathSync.native(backend.binary);
    const withinVersion = relative(versionRoot, binary);
    if (isAbsolute(withinVersion) || withinVersion.startsWith(".." + sep)) return null;
    const exe = process.platform === "win32" ? "llama-server.exe" : "llama-server";
    if (![join(build, exe), join(build, "bin", exe), join(build, "build", "bin", exe)].some(candidate => relative(candidate, withinVersion) === "")) return null;
    const st = statSync(binary, { bigint: true });
    if (!st.isFile() || !backend.placementBuild || backend.placementBuild !== installedPlacementBuild(binary)) return null;
    return JSON.stringify([backend.coreVersion, backend.installedAt, binary, String(st.ino), String(st.mtimeNs)]);
  } catch {
    return null;
  }
}

/** Identifies the contents installed on this OS and architecture. Reads are bounded
 * in memory; an unchanged file can reuse the digest on subsequent launch checks. */
let lastDigest: { key: string; value: string } | undefined;
export function installedPlacementBuild(binary: string): string | undefined {
  try {
    const fd = openSync(binary, "r");
    try {
      const file = fstatSync(fd, { bigint: true });
      if (!file.isFile()) return undefined;
      const key = [binary, file.dev, file.ino, file.size, file.ctimeNs, file.mtimeNs].join("|");
      if (lastDigest?.key === key) return lastDigest.value;
      const hash = createHash("sha256");
      const chunk = Buffer.allocUnsafe(64 * 1024);
      let count: number;
      while ((count = readSync(fd, chunk)) > 0) hash.update(chunk.subarray(0, count));
      if (fstatSync(fd, { bigint: true }).ctimeNs !== file.ctimeNs) return undefined;
      const value = [process.platform, process.arch, hash.digest("hex")].join("/");
      lastDigest = { key, value };
      return value;
    } finally { closeSync(fd); }
  } catch { return undefined; }
}

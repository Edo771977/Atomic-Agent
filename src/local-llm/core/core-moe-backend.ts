import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { isCoreInstalled } from "./core-install.js";
import { coreVersionDir, readCoreBackend } from "./core-state.js";

/** Only Core's selected, installed llama.cpp build can receive an expert placement. */
export function cpuMoeBackendIdentity(dataDir: string): string | null {
  const backend = readCoreBackend(dataDir);
  if (!backend || backend.provider !== "llamacpp" || !isCoreInstalled(dataDir, backend.coreVersion)) return null;
  if (![backend.version, backend.backend].every(value => typeof value === "string" && /^[\w.-]+$/.test(value) && value !== "." && value !== "..")) return null;
  try {
    const versionRoot = realpathSync.native(coreVersionDir(dataDir, backend.coreVersion));
    const build = join("data", "llamacpp", "backends", backend.version, backend.backend);
    const binary = realpathSync.native(backend.binary);
    const withinVersion = relative(versionRoot, binary);
    if (isAbsolute(withinVersion) || withinVersion.startsWith(".." + sep)) return null;
    const exe = process.platform === "win32" ? "llama-server.exe" : "llama-server";
    if (![join(build, exe), join(build, "bin", exe), join(build, "build", "bin", exe)].some(candidate => relative(candidate, withinVersion) === "")) return null;
    const st = statSync(binary, { bigint: true });
    if (!st.isFile()) return null;
    return JSON.stringify([backend.coreVersion, backend.installedAt, binary, String(st.ino), String(st.mtimeNs)]);
  } catch {
    return null;
  }
}

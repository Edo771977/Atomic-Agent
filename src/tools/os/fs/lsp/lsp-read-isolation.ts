import { buildCommandEnv } from "../../../../sandbox/command-env.js";
/** Linux LSP runtime paths, never a project/parent-directory read grant. */
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { buildOsSandboxEnv, buildOsSandboxPolicy, type OsSandboxPolicy } from "../../../../sandbox/os-sandbox.js";

export const LSP_READ_BOUNDARY_NOTE = "Linux TypeScript LSP reads are limited to the chosen project and its resolved server, TypeScript, Node and system libraries. Sibling and hoisted user packages are unavailable. Use a self-contained project with node_modules inside the chosen root; open-read fallback is disabled.";
export class LspReadIsolationError extends Error {
  constructor() { super("LSP read isolation could not start. " + LSP_READ_BOUNDARY_NOTE + " Check the installed toolchain/Bubblewrap and retry."); this.name = "LspReadIsolationError"; }
}
/** ldd is run only for the already trusted agent Node and system env, never a project binary. */
export function sharedLibraryPaths(output: string): string[] {
  if (output.includes("=> not found")) throw new LspReadIsolationError();
  return output.split("\n").flatMap(line => {
    const match = /=>\s+(\/.*?)\s+\(0x[\da-f]+\)|^\s*(\/.*?)\s+\(0x[\da-f]+\)/i.exec(line);
    return match ? [match[1] ?? match[2]!] : [];
  });
}
/** Resolve only ordinary ancestor node_modules, never NODE_PATH or Node global search folders. */
function localPackage(name: string, from: string): string {
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name)) throw new LspReadIsolationError();
  for (let path = from, depth = 0; depth < 64; path = dirname(path), depth++) {
    const manifest = join(path, "node_modules", name, "package.json");
    if (existsSync(manifest)) return realpathSync.native(manifest);
    if (dirname(path) === path) break;
  }
  throw new LspReadIsolationError();
}
/** Use the agent's real Node, not an env/PATH shim hidden by the read boundary. */
export function lspNodeInvocation(binary: string, args: readonly string[]): { command: string; args: string[] } {
  const file = realpathSync.native(binary), fd = openSync(file, "r");
  let first = "";
  try { const bytes = Buffer.alloc(512); first = bytes.subarray(0, readSync(fd, bytes)).toString("utf8").split(/\r?\n/, 1)[0]!; }
  finally { closeSync(fd); }
  return /^#!\s*(?:\/usr\/bin\/env\s+node|\/[^\s]+\/node)\s*$/.test(first)
    ? { command: realpathSync.native(process.execPath), args: [file, ...args] } : { command: file, args: [...args] };
}
export function isTypeScriptLsp(binary: string, serverId?: string): boolean {
  if (serverId !== undefined) return serverId === "typescript";
  const file = realpathSync.native(binary);
  return /^typescript-language-server(?:\.cmd)?$/i.test(basename(binary)) || /(?:^|[\\/])typescript-language-server(?:[\\/]|$)/i.test(file);
}
interface Package { root: string; json: { name?: string; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> } }
function packageOf(file: string): Package | null {
  for (let path = dirname(file), depth = 0; depth < 24; depth++, path = dirname(path)) {
    const manifest = join(path, "package.json");
    if (existsSync(manifest)) {
      const size = statSync(manifest).size; if (size > 512 * 1024) throw new LspReadIsolationError();
      const json = JSON.parse(readFileSync(manifest, "utf8")) as Package["json"];
      if (typeof json.name === "string") return { root: path, json };
    }
    if (dirname(path) === path) break;
  }
  return null;
}
export function collectLspRuntimeReadPaths(binary: string, root: string): string[] {
  try {
    const paths = new Set<string>(), packages = new Map<string, Package>();
    const boundary = buildOsSandboxPolicy({ workspaceRoots: [root], network: false });
    const contains = (parent: string, child: string) => { const path = relative(parent, child); return path === "" || path !== ".." && !path.startsWith("../") && !path.startsWith("..\\") && !isAbsolute(path); };
    const admitPackage = (path: string) => {
      const actual = realpathSync.native(path), project = realpathSync.native(root);
      if (actual === boundary.home || contains(actual, boundary.stateDir) || contains(boundary.stateDir, actual) || actual !== project && contains(actual, project)) throw new LspReadIsolationError();
    };
    const add = (path: string) => { if (!isAbsolute(path)) throw new LspReadIsolationError(); paths.add(path); paths.add(realpathSync.native(path)); };
    const addPackage = (pkg: Package | null) => { if (pkg && !packages.has(pkg.root)) { if (packages.size >= 128) throw new LspReadIsolationError(); admitPackage(pkg.root); packages.set(pkg.root, pkg); add(pkg.root); } };
    const actualBinary = realpathSync.native(binary);
    add(binary); add(process.execPath);
    for (const executable of [process.execPath, "/usr/bin/env"]) {
      if (!existsSync(executable)) continue;
      add(executable);
      const output = execFileSync("/usr/bin/ldd", [executable], { encoding: "utf8", timeout: 5000, maxBuffer: 64 * 1024, env: { PATH: "/usr/bin:/bin", LC_ALL: "C" } });
      for (const path of sharedLibraryPaths(output)) add(path);
    }
    for (const path of ["/etc/ld.so.cache", "/etc/localtime"]) if (existsSync(path)) add(path);
    addPackage(packageOf(actualBinary));
    // Prefer the selected project's SDK, then the server's SDK. Never mount its node_modules parent.
    for (const from of [root, dirname(actualBinary)]) {
      let manifest: string;
      try { manifest = localPackage("typescript", from); } catch { continue; }
      addPackage(packageOf(manifest)); break;
    }
    for (const pkg of packages.values()) {
      for (const dependency of Object.keys(pkg.json.dependencies ?? {})) addPackage(packageOf(localPackage(dependency, pkg.root)));
      for (const dependency of Object.keys(pkg.json.optionalDependencies ?? {})) {
        let manifest: string;
        try { manifest = localPackage(dependency, pkg.root); } catch { continue; }
        addPackage(packageOf(manifest));
      }
    }
    return [...paths].sort((a, b) => a.length - b.length || a.localeCompare(b, "en"));
  } catch { throw new LspReadIsolationError(); }
}
export function lspReadPolicy(root: string, runtimePaths: readonly string[]): OsSandboxPolicy {
  const policy = buildOsSandboxPolicy({ workspaceRoots: [root], readOnlyWorkspaceRoots: [root], network: false, readOnlyRuntimePaths: [...runtimePaths, root] });
  return { ...policy, writableRoots: [] };
}
/** Preserve ordinary diagnostics; explain missing project/config dependencies within this boundary. */
export function explainLspReadDiagnostic<T extends { code?: string | number; message: string }>(diagnostic: T): T {
  return [2307, 6053, 5083].includes(Number(diagnostic.code)) ? { ...diagnostic, message: "Linux LSP cannot read sibling or hoisted packages outside the chosen root; keep dependencies inside it. No open-read fallback.\n" + diagnostic.message } : diagnostic;
}

export function lspChildEnv(root: string): NodeJS.ProcessEnv {
  const filtered = Object.fromEntries(Object.entries(buildCommandEnv(process.env)).filter(([name]) =>
    !/^(?:NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONHOME|PYTHONSTARTUP|RUBYOPT|RUBYLIB|PERL5OPT|PERL5LIB|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|BASH_ENV|BASH_FUNC_.*%%|ENV)$/i.test(name)));
  return buildOsSandboxEnv(filtered, false, root);
}

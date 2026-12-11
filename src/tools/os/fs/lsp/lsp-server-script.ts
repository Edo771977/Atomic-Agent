import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, join, relative } from "node:path";
export const LSP_SCRIPT_OPTION = "ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT";
export class LspServerScriptError extends Error {
  constructor() { super("Cannot resolve the real TypeScript language-server script without executing its shim. Set " + LSP_SCRIPT_OPTION + " to the installed lib/cli.mjs script and retry os.code.lsp. The tool does not run without read isolation."); this.name = "LspServerScriptError"; }
}
export function nodeServerScript(file: string): boolean {
  if ([".js", ".mjs", ".cjs"].includes(extname(file).toLowerCase())) return statSync(file).isFile();
  const fd = openSync(file, "r");
  try { const bytes = Buffer.alloc(512), line = bytes.subarray(0, readSync(fd, bytes)).toString("utf8").split(/\r?\n/, 1)[0]!;
    return /^#!\s*(?:\/usr\/bin\/env\s+node|\/[^\s]+\/node)\s*$/.test(line);
  } finally { closeSync(fd); }
}
/** Read metadata only; never execute a manager or scan/mount the user's home. */
export function resolveLspServerScript(binary: string, root: string, locations: { node?: string; home?: string } = {}): string {
  const configured = process.env[LSP_SCRIPT_OPTION];
  if (configured !== undefined) {
    if (!isAbsolute(configured) || !existsSync(configured) || !nodeServerScript(configured)) throw new LspServerScriptError();
    return realpathSync.native(configured);
  }
  const pkg = "typescript-language-server";
  const versions = (path: string) => { try { return readdirSync(path).sort((a,b) => b.localeCompare(a, "en", { numeric: true })).slice(0,128).map(name => join(path,name)); } catch { return []; } };
  const prefix = dirname(dirname(realpathSync.native(locations.node ?? process.execPath)));
  const candidates = [join(root,"node_modules",pkg), join(prefix,"lib","node_modules",pkg),
    ...versions(join(locations.home ?? homedir(),".volta","tools","image","packages",pkg)).flatMap(path => [join(path,"node_modules",pkg), join(path,"lib","node_modules",pkg)]),
    ...versions(join(locations.home ?? homedir(),".asdf","installs","nodejs")).map(path => join(path,"lib","node_modules",pkg))];
  for (const candidate of candidates) {
    if (!existsSync(join(candidate,"package.json"))) continue;
    try {
      if (statSync(join(candidate,"package.json")).size > 512*1024) throw new LspServerScriptError();
      const manifest = JSON.parse(readFileSync(join(candidate,"package.json"),"utf8")) as { name?: string; bin?: string | Record<string,string> };
      if (manifest.name !== pkg) continue;
      const bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.[pkg]; if (!bin) continue;
      const packageRoot = realpathSync.native(candidate), script = realpathSync.native(join(packageRoot,bin)), path = relative(packageRoot,script);
      if (isAbsolute(path) || path === ".." || path.startsWith("../") || path.startsWith("..\\")) throw new LspServerScriptError();
      if (nodeServerScript(script)) return script;
    } catch (error) { if (error instanceof LspServerScriptError) throw error; }
  }
  if (nodeServerScript(binary)) return realpathSync.native(binary);
  throw new LspServerScriptError();
}

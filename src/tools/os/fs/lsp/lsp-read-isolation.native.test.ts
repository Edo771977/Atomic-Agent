import { createLspDiagnostics } from "./lsp-diagnostics.js";
import { execFileSync } from "node:child_process";
import Module from "node:module";
import { collectLspRuntimeReadPaths } from "./lsp-read-isolation.js";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { chmodSync, cpSync, realpathSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { ApprovalGate } from "../../../../approval/approval-gate.js";
import { startIsolatedLspProcess } from "./lsp-process-lifecycle.js";
import { createJsonRpcConnection } from "./lsp-jsonrpc.js";
import { startLspClient } from "./lsp-client.js";

const native = process.platform === "linux" && process.env.ATOMIC_AGENT_REQUIRE_LSP_ISOLATION === "1";
const sentinel = "NATIVE_LSP_SIBLING_LITERAL_SENTINEL";
let root: string, sibling: string, source: string, binary: string;
const cleanup: Array<() => void> = [];
describe.runIf(native)("native Linux LSP read boundary", () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "lsp selected project "));
    // The chosen project is ordinary scratch. The sibling package is on the
    // explicitly configured toolchain parent, reached through a dependency link.
    sibling = mkdtempSync(join(process.env.ATOMIC_AGENT_LSP_SIBLING_FIXTURE_ROOT ?? "/opt/atomic-lsp-proof/node_modules", "lsp sibling "));
    source = join(root, "nested", "main.ts"); mkdirSync(join(root, "nested")); mkdirSync(join(root, "node_modules"));
    binary = process.env.ATOMIC_AGENT_TEST_LSP_BINARY!; if (!binary) throw Error("A real installed TypeScript language server is required.");
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "commonjs", moduleResolution: "node", target: "es2022" }, include: ["nested/*.ts"] }));
    writeFileSync(join(sibling, "package.json"), JSON.stringify({ name: "sibling", types: "index.ts" }));
    writeFileSync(join(sibling, "index.ts"), `export const K = ${JSON.stringify(sentinel)} as const;`);
    symlinkSync(sibling, join(root, "node_modules", "sibling"), "dir");
  });
  afterEach(() => {
    for (const stop of cleanup.splice(0)) stop();
    vi.unstubAllEnvs();
    if (root) rmSync(root, { recursive: true, force: true });
    if (sibling) rmSync(sibling, { recursive: true, force: true });
  });
  const approvals = () => {
    const gate = new ApprovalGate({ level: 5, emit: request => gate.resolve({ approvalId: request.approvalId, approved: true }) });
    return gate;
  };
  async function isolated(text: string) {
    writeFileSync(source, text);
    const process = await startIsolatedLspProcess({ binary, args: ["--stdio"], rootDir: root, sessionId: "native-read-proof", approvals: approvals(), signal: new AbortController().signal });
    cleanup.push(() => process.stop());
    const rpc = createJsonRpcConnection(process.child.stdout, process.child.stdin); cleanup.push(() => rpc.dispose());
    let diagnostics: unknown[] = [];
    rpc.onNotification((method, params) => { const p = params as { uri?: string; diagnostics?: unknown[] };
      if (method === "textDocument/publishDiagnostics" && p.uri === pathToFileURL(source).href && p.diagnostics?.length) diagnostics = p.diagnostics;
    });
    await rpc.request("initialize", { processId: null, rootUri: pathToFileURL(root).href, workspaceFolders: [{ uri: pathToFileURL(root).href, name: "inert project" }], capabilities: { textDocument: { synchronization: { didSave: false, dynamicRegistration: false }, publishDiagnostics: { versionSupport: true } }, workspace: { configuration: true, workspaceFolders: true } }, initializationOptions: { disableAutomaticTypingAcquisition: true } }, 20000);
    rpc.notify("initialized", {}); rpc.notify("textDocument/didOpen", { textDocument: { uri: pathToFileURL(source).href, languageId: "typescript", version: 1, text } });
    await expect.poll(() => diagnostics.length, { timeout: 15000 }).toBeGreaterThan(0);
    const hover = await rpc.request("textDocument/hover", { textDocument: { uri: pathToFileURL(source).href }, position: { line: 3, character: 2 } }, 15000);
    return { hover, diagnostics };
  }
  const siblingSource = "import { K } from 'sibling';\nconst value = K;\nconst check: 'ordinary' = value;\nvalue;\n";
  const ordinarySource = "import { K } from 'internal';\nconst value = K;\nconst wrong: number = 'ordinary';\nvalue;\n";
  function internal() {
    const path = join(root, "node_modules", "internal"); mkdirSync(path);
    writeFileSync(join(path, "package.json"), JSON.stringify({ name: "internal", types: "index.d.ts" }));
    writeFileSync(join(path, "index.d.ts"), "export declare const K: 'ordinary';");
  }
  it("keeps the sibling literal out of real hover and diagnostics", async () => {
    const result = await isolated(siblingSource);
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(JSON.stringify(result.diagnostics)).toContain("2307");
    console.info(JSON.stringify({ proof: "executed", server: "typescript-language-server", operation: "isolated sibling", hoverContainsSentinel: JSON.stringify(result.hover).includes(sentinel), diagnosticsContainSentinel: JSON.stringify(result.diagnostics).includes(sentinel) }));
  }, 45000);
  it("accepts a nested project with internal node_modules for hover and diagnostics", async () => {
    internal(); const result = await isolated(ordinarySource);
    expect(JSON.stringify(result.hover)).toContain("ordinary"); expect(JSON.stringify(result.diagnostics)).toContain("2322");
  }, 45000);
  it("keeps sibling literals out of the legacy diagnostic server too", async () => {
    writeFileSync(source, siblingSource);
    const client = await startLspClient({ binary, args: ["--stdio"], rootDir: root, initializeTimeoutMs: 20000, initializationOptions: { disableAutomaticTypingAcquisition: true } }); cleanup.push(() => client.dispose());
    const diagnostics = await client.diagnose(source, "typescript", siblingSource, 15000);
    expect(diagnostics).not.toBeNull(); expect(JSON.stringify(diagnostics)).not.toContain(sentinel);
    expect(JSON.stringify(diagnostics)).toContain("2307");
  }, 45000);
  it("preserves ordinary internal dependency diagnostics in the legacy client", async () => {
    internal(); writeFileSync(source, ordinarySource);
    const client = await startLspClient({ binary, args: ["--stdio"], rootDir: root, initializeTimeoutMs: 20000, initializationOptions: { disableAutomaticTypingAcquisition: true } }); cleanup.push(() => client.dispose());
    const diagnostics = await client.diagnose(source, "typescript", ordinarySource, 15000);
    expect(JSON.stringify(diagnostics)).toContain("2322");
  }, 45000);
  it("accepts native aliases of the project and server with spaces", async () => {
    const actualRoot = root, actualSource = source, actualBinary = binary, alias = root + " alias";
    let madeAlias = false;
    try {
      symlinkSync(actualRoot, alias, "dir"); madeAlias = true;
      const serverAlias = join(actualRoot, "native server alias"); symlinkSync(actualBinary, serverAlias, "file");
      root = alias; source = join(root, "nested", "main.ts"); binary = serverAlias;
      internal(); const result = await isolated(ordinarySource); expect(JSON.stringify(result.hover)).toContain("ordinary");
      const client = await startLspClient({ binary, args: ["--stdio"], rootDir: root, initializeTimeoutMs: 20000, initializationOptions: { disableAutomaticTypingAcquisition: true } }); cleanup.push(() => client.dispose());
      expect(JSON.stringify(await client.diagnose(source, "typescript", ordinarySource, 15000))).toContain("2322");
    } finally { root = actualRoot; source = actualSource; binary = actualBinary; if (madeAlias) unlinkSync(alias); }
  }, 45000);
  it("denies the sibling OS read while retaining an ordinary project read", async () => {
    vi.stubEnv("OPENAI_API_KEY", "LSP_NATIVE_CREDENTIAL_SENTINEL");
    const script = join(root, "probe.mjs"); writeFileSync(join(root, "ordinary.txt"), "ordinary");
    writeFileSync(script, `import fs from 'node:fs';let outside='blocked';try{outside=fs.readFileSync(${JSON.stringify(join(sibling, "index.ts"))},'utf8')}catch{};let writeDenied=false;try{fs.writeFileSync(${JSON.stringify(join(root, 'ordinary.txt'))},'replaced')}catch{writeDenied=true};fs.writeFileSync('/tmp/ordinary-cache','ordinary');console.log(JSON.stringify({writeDenied,cache:fs.readFileSync('/tmp/ordinary-cache','utf8'),ordinary:fs.readFileSync(${JSON.stringify(join(root, "ordinary.txt"))},'utf8'),outside,hasCredential:!!process.env.OPENAI_API_KEY}));setInterval(()=>{},1000);`);
    const child = await startIsolatedLspProcess({ binary: process.execPath, args: [script], rootDir: root, sessionId: "native-raw-proof", approvals: approvals(), signal: new AbortController().signal }); cleanup.push(() => child.stop());
    let output = ""; child.child.stdout.on("data", bytes => { output += bytes; });
    await expect.poll(() => output.includes("\n"), { timeout: 10000 }).toBe(true);
    expect(JSON.parse(output.trim())).toEqual({ ordinary: "ordinary", outside: "blocked", hasCredential: false, writeDenied: true, cache: "ordinary" });
  }, 45000);
  it.each(["symlink", "shim"])("keeps TypeScript diagnostics and tools working with PATH node %s", async kind => {
    const bin = join(sibling, "fake brew bin"); mkdirSync(bin); const node = join(bin, "node");
    if (kind === "symlink") symlinkSync(process.execPath, node);
    else { writeFileSync(node, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$@"\n`); chmodSync(node, 0o755); }
    vi.stubEnv("PATH", bin + ":/usr/bin:/bin"); internal(); writeFileSync(source, ordinarySource);
    const client = await startLspClient({ binary, args: ["--stdio"], rootDir: root, initializeTimeoutMs: 20000, initializationOptions: { disableAutomaticTypingAcquisition: true } }); cleanup.push(() => client.dispose());
    expect(JSON.stringify(await client.diagnose(source, "typescript", ordinarySource, 15000))).toContain("2322");
    expect(JSON.stringify((await isolated(ordinarySource)).hover)).toContain("ordinary");
  }, 45000);
  it("ignores a foreign TypeScript SDK from NODE_PATH when selecting the server SDK", async () => {
    const global = join(sibling, "foreign global"), pkg = join(global, "typescript"); mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "0.0.0", main: "index.js" })); writeFileSync(join(pkg, "index.js"), "throw Error('foreign SDK must not execute');");
    const previous = process.env.NODE_PATH, reset = () => (Module as unknown as { _initPaths(): void })._initPaths();
    vi.stubEnv("NODE_PATH", global); reset();
    try { internal(); expect(collectLspRuntimeReadPaths(binary, root)).not.toContain(pkg); expect(JSON.stringify((await isolated(ordinarySource)).hover)).toContain("ordinary"); }
    finally { vi.stubEnv("NODE_PATH", previous); reset(); }
  }, 45000);
  it.each(["home", "state", "workspace-ancestor"])("refuses a package manifest that would mount the %s", kind => {
    const base = join(sibling, "metadata parent"), project = join(base, "project"); mkdirSync(project, { recursive: true });
    const pkg = kind === "state" ? join(base, "state") : base; mkdirSync(join(pkg, "bin"), { recursive: true });
    const server = join(pkg, "bin", "fixture-server"); writeFileSync(server, "#!/usr/bin/env node\nsetInterval(()=>{},1000);"); chmodSync(server, 0o755);
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "unrelated-home-project" }));
    if (kind === "home") vi.stubEnv("HOME", base);
    if (kind === "state") vi.stubEnv("ATOMIC_AGENT_STATE_DIR", pkg);
    expect(() => collectLspRuntimeReadPaths(server, project)).toThrow("LSP read isolation");
  });
  it.each(["system", "venv"])("preserves ordinary Python imports from a %s installation", async kind => {
    const pyright = process.env.ATOMIC_AGENT_TEST_PYRIGHT_BINARY; if (!pyright) throw Error("A real installed Pyright language server is required.");
    let imported = "jwt", python = "/usr/bin";
    if (kind === "venv") {
      const venv = join(sibling, "active venv"); execFileSync("/usr/bin/python3", ["-m", "venv", venv], { timeout: 30000 });
      const lib = execFileSync(join(venv, "bin", "python"), ["-c", "import sysconfig;print(sysconfig.get_path('purelib'))"], { encoding: "utf8" }).trim();
      imported = "fixture_venv_package"; mkdirSync(join(lib, imported)); writeFileSync(join(lib, imported, "__init__.py"), "VALUE = 1\n");
      writeFileSync(join(root, "pyrightconfig.json"), JSON.stringify({ venvPath: sibling, venv: "active venv" }));
      python = join(venv, "bin"); vi.stubEnv("VIRTUAL_ENV", venv);
    }
    vi.stubEnv("PATH", dirname(process.execPath) + ":" + python + ":/usr/bin:/bin");
    const file = join(root, "ordinary.py"), text = `import ${imported}\nimport notexisting_mod\n`; writeFileSync(file, text);
    const client = await startLspClient({ binary: pyright, args: ["--stdio"], rootDir: root, initializeTimeoutMs: 20000 }); cleanup.push(() => client.dispose());
    const diagnostics = await client.diagnose(file, "python", text, 15000); expect(diagnostics).not.toBeNull();
    const messages = diagnostics!.map(d => d.message).join("\n"); expect(messages).toContain("notexisting_mod");
    expect(messages).not.toContain(`Import "${imported}" could not be resolved`);
  }, 60000);

  it.each(["asdf", "volta"])("resolves the real server package without executing a %s server shim", async kind => {
    const installed = realpathSync.native(binary), home = join(sibling,"manager home");
    vi.stubEnv("HOME",home);
    const packages = kind === "asdf" ? join(home,".asdf","installs","nodejs","25.9.0","lib","node_modules") : join(home,".volta","tools","image","packages","typescript-language-server","1.0.0","node_modules");
    const pkg = join(packages,"typescript-language-server");
    // Installed fixture package is copied as data; the fake manager is never executed.
    cpSync(dirname(dirname(installed)), pkg, { recursive: true });
    symlinkSync(join(dirname(dirname(dirname(installed))), "typescript"), join(packages,"typescript"), "dir");
    const bin = join(sibling, kind + " manager"); mkdirSync(bin); binary = join(bin, "typescript-language-server");
    if (kind === "asdf") { writeFileSync(binary, "#!/usr/bin/env bash\nexit 97\n"); chmodSync(binary, 0o755); }
    else { const elf = join(bin, "volta-shim"); cpSync("/usr/bin/false", elf); symlinkSync(elf, binary); }
    vi.stubEnv("PATH", bin + ":/usr/bin:/bin"); internal(); writeFileSync(source, ordinarySource);
    const client = await startLspClient({ binary, serverId: "typescript", args: ["--stdio"], rootDir: root, initializeTimeoutMs: 20000, initializationOptions: { disableAutomaticTypingAcquisition: true } }); cleanup.push(() => client.dispose());
    expect(JSON.stringify(await client.diagnose(source, "typescript", ordinarySource, 15000))).toContain("2322");
    expect(JSON.stringify((await isolated(ordinarySource)).hover)).toContain("ordinary");
    writeFileSync(source, siblingSource);
    const denied = await client.diagnose(source, "typescript", siblingSource, 15000); expect(denied).not.toBeNull();
    expect(JSON.stringify(denied)).toContain("2307"); expect(JSON.stringify(denied)).not.toContain(sentinel);
    expect(JSON.stringify(await isolated(siblingSource))).not.toContain(sentinel);
  }, 60000);
  it("refuses an unresolved server shim in the model-callable lifecycle with the script option", async () => {
    const shim = join(sibling, "typescript-language-server"); writeFileSync(shim, "#!/usr/bin/env bash\nexit 97\n"); chmodSync(shim, 0o755);
    vi.stubEnv("HOME", join(sibling, "empty home"));
    await expect(startIsolatedLspProcess({ binary: shim, serverId: "typescript", args: ["--stdio"], rootDir: root, sessionId: "missing-script", approvals: approvals(), signal: new AbortController().signal })).rejects.toThrow("ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT");
  }, 30000);

  it("keeps unresolved-shim diagnostic compatibility with a one-time warning", async () => {
    const installed = binary, shim = join(sibling,"typescript-language-server");
    writeFileSync(shim, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(installed)} "$@"\n`); chmodSync(shim,0o755);
    vi.stubEnv("HOME",join(sibling,"empty home")); internal(); writeFileSync(source,ordinarySource);
    const client = await startLspClient({binary:shim,serverId:"typescript",args:["--stdio"],rootDir:root,initializeTimeoutMs:20000,initializationOptions:{disableAutomaticTypingAcquisition:true}});cleanup.push(()=>client.dispose());
    expect(JSON.stringify(await client.diagnose(source,"typescript",ordinarySource,15000))).toContain("2322");
    expect(client.takeWarning?.()).toContain("ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT");expect(client.takeWarning?.()).toBeNull();
  },45000);

  it("starts configured-script diagnostics when no server command is on PATH", async () => {
    vi.stubEnv("ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT",binary);vi.stubEnv("PATH","/usr/bin:/bin");internal();writeFileSync(source,ordinarySource);
    const diagnostics=createLspDiagnostics({enabled:true,findRoot:()=>root,isTrustedProject:()=>true,startupWaitMs:20000,diagnosticsTimeoutMs:15000});cleanup.push(()=>diagnostics.dispose());
    const result=await diagnostics.diagnoseChange({absolute:source,display:"nested/main.ts",change:"write",after:ordinarySource,scopeRoots:[root]});
    expect(result).toContain("2322");expect(result).not.toContain("unsandboxed");
  },45000);

});

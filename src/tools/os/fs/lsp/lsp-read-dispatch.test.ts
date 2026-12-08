import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ToolContext } from "../../../tool-registry.js";
import { createLspReadDispatch } from "./lsp-read-dispatch.js";

let base: string, root: string, source: string, outside: string, protectedFile: string;
let ctx: ToolContext;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "lsp scoped project ")));
  root = join(base, "nested project"); mkdirSync(root);
  source = join(root, "source file.ts"); outside = join(base, "outside.ts"); protectedFile = join(root, "input private.ts");
  for (const path of [source, outside, protectedFile]) writeFileSync(path, "export const value = 42;\n");
  ctx = { workingDir: root, sessionId: "owner", stepIndex: 0, signal: new AbortController().signal };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
const uri = (path: string) => pathToFileURL(path).href;
const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } };
function fixture(answer: unknown = []) {
  const request = vi.fn(async (_method: string, _params: unknown, _timeout: number): Promise<unknown> => answer);
  const sync = vi.fn((_path: string, _language: string, _text: string): void => {});
  const checkRead = vi.fn(async (_tool: string, _args: Record<string, unknown>, _ctx: ToolContext, _target?: string): Promise<import("../../../../compressor/result-compressor.js").CompressedToolResult | null> => null);
  const protectedInputs = vi.fn(() => [protectedFile]);
  const dispatch = createLspReadDispatch({ transport: { request, sync }, checkRead, protectedInputs,
    readRoots: () => [root] });
  return { dispatch, request, sync, checkRead, protectedInputs };
}
const input = (path: string, action = "definition") => ({ action, uri: uri(path), line: 0, character: 1, languageId: "typescript" });

it.each(["definition", "references", "hover", "symbols"])("accepts ordinary nested project with spaces: %s", async action => {
  const f = fixture(action === "hover" ? { contents: "value" } : [{ uri: uri(source), range }]);
  await f.dispatch(input(source, action), ctx);
  expect(f.request).toHaveBeenCalledOnce(); expect(f.sync).toHaveBeenCalledOnce();
  expect(f.checkRead).toHaveBeenCalledWith("os.code.lsp", { path: source }, ctx, "os.fs.read");
});
it.each(["rename", "codeAction", "format", "textDocument/rename", "__proto__"])("refuses every non-read operation: %s", async action => {
  const f = fixture(); await expect(f.dispatch(input(source, action), ctx)).rejects.toThrow(/read|operation/i);
  expect(f.request).not.toHaveBeenCalled(); expect(f.sync).not.toHaveBeenCalled();
});
it("checks canonical input scope before syncing any source bytes", async () => {
  const f = fixture(); await expect(f.dispatch(input(outside), ctx)).rejects.toThrow(/refused/i);
  expect(f.request).not.toHaveBeenCalled(); expect(f.sync).not.toHaveBeenCalled();
});
it("protects input files before syncing, including a symlink alias", async () => {
  const alias = join(root, "input alias"); symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
  for (const path of [protectedFile, join(alias, "input private.ts")]) {
    const f = fixture(); await expect(f.dispatch(input(path), ctx)).rejects.toThrow(/refused/i);
    expect(f.sync).not.toHaveBeenCalled();
  }
});
it("honors the host read/secret check at dispatch, with a normal accepted control", async () => {
  const f = fixture(); f.checkRead.mockResolvedValueOnce({ status: "error" } as never);
  await expect(f.dispatch(input(source), ctx)).rejects.toThrow(/refused/i);
  expect(f.request).not.toHaveBeenCalled(); await f.dispatch(input(source), ctx);
  expect(f.request).toHaveBeenCalledOnce();
});
it("canonicalizes percent encoding, dot segments and symlinks to an accepted file", async () => {
  const alias = join(base, "project alias"); symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
  const f = fixture(); const u = uri(join(alias, "source file.ts")).replace("source%20file", "./source%20file");
  await f.dispatch({ ...input(source), uri: u }, ctx);
  expect(f.sync.mock.calls[0]?.[0]).toBe(source);
  expect(JSON.stringify(f.request.mock.calls)).toContain(uri(source));
});
it("rejects an in-scope link that resolves outside, while accepting an in-scope link", async () => {
  symlinkSync(base, join(root, "escape"), process.platform === "win32" ? "junction" : "dir");
  const f = fixture(); await expect(f.dispatch(input(join(root, "escape", "outside.ts")), ctx)).rejects.toThrow(/refused/i);
  await f.dispatch(input(source), ctx); expect(f.request).toHaveBeenCalledOnce();
});
it.each(["https://example.com/a", "file:///bad%ZZ", "file:///bad%00", "file:///bad%2Fname", "file:///a#fragment", "file:///a?query"])("refuses malformed/nonlocal URI: %s", async bad => {
  const f = fixture(); await expect(f.dispatch({ ...input(source), uri: bad }, ctx)).rejects.toThrow(/refused/i);
  expect(f.sync).not.toHaveBeenCalled();
});
it("drops outside/protected/non-file locations and unknown fields, retaining the canonical normal hit", async () => {
  const f = fixture([{ uri: uri(outside), range, label: "hidden" }, { targetUri: uri(protectedFile), targetSelectionRange: range },
    { uri: "https://example.com/hidden", range }, { uri: uri(source), range, extra: uri(outside) }]);
  const result = await f.dispatch(input(source), ctx);
  expect(result).toEqual({ kind: "hits", hits: [{ uri: uri(source), range }] });
  expect(JSON.stringify(result)).not.toContain("outside");
});
it("rechecks scope after a pending server response and never reuses prior admission", async () => {
  const f = fixture([{ uri: uri(source), range }]);
  f.request.mockImplementationOnce(async () => { f.checkRead.mockResolvedValue({ status: "error" } as never); return [{ uri: uri(source), range }]; });
  expect(await f.dispatch(input(source), ctx)).toEqual({ kind: "hits", hits: [] });
});
it("checks every symbol and nested child location before exposing names", async () => {
  const f = fixture([{ name: "ordinary", range, children: [{ name: "hidden", location: { uri: uri(outside), range } }] },
    { name: "private", location: { uri: uri(protectedFile), range } }]);
  expect(await f.dispatch(input(source, "symbols"), ctx)).toEqual({ kind: "hits", hits: [{ uri: uri(source), range, name: "ordinary" }] });
});
it("drops a hover containing an outside URI, keeping ordinary and scoped hover text", async () => {
  const f = fixture({ contents: [{ value: `see ${uri(outside)}` }, { value: "const value: 42" }, { value: `see ${uri(source)}` }] });
  const result = await f.dispatch(input(source, "hover"), ctx);
  expect(result).toEqual({ kind: "hover", text: `const value: 42\n\nsee ${uri(source)}` });
});
it("canonicalizes hover URI aliases and drops single-slash file URIs outside scope", async () => {
  const alias = join(root, "alias"); symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
  const f = fixture({ contents: [{ value: uri(join(alias, "source file.ts")) }, { value: uri(outside).replace("file:///", "file:/") }] });
  expect(await f.dispatch(input(source, "hover"), ctx)).toEqual({ kind: "hover", text: uri(source) });
});
it("rechecks protected inputs after the read decision, accepting an unchanged inventory", async () => {
  const f = fixture(); f.checkRead.mockImplementationOnce(async () => { f.protectedInputs.mockReturnValue([source]); return null; });
  await expect(f.dispatch(input(source), ctx)).rejects.toThrow(/refused/i);
  expect(f.sync).not.toHaveBeenCalled();
  f.protectedInputs.mockReturnValue([protectedFile]); await f.dispatch(input(source), ctx);
  expect(f.sync).toHaveBeenCalledOnce();
});
it("accepts absent protected inventory entries without weakening protection of existing inputs", async () => {
  const f = fixture(); f.protectedInputs.mockReturnValue([join(root, "missing-input")]);
  await f.dispatch(input(source), ctx);
  f.protectedInputs.mockReturnValue([protectedFile]);
  await expect(f.dispatch(input(protectedFile), ctx)).rejects.toThrow(/refused/i);
  expect(f.request).toHaveBeenCalledOnce();
});
it("does not sync a target retargeted while waiting at the host dispatch check", async () => {
  const alias = join(root, "alias"); symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
  const f = fixture(); f.checkRead.mockImplementationOnce(async () => {
    rmSync(alias); symlinkSync(base, alias, process.platform === "win32" ? "junction" : "dir"); return null;
  });
  await expect(f.dispatch(input(join(alias, "source file.ts")), ctx)).rejects.toThrow(/refused/i);
  expect(f.sync).not.toHaveBeenCalled();
});
it("refuses a different descriptor identity after host admission while ordinary reads remain accepted", async () => {
  const f = fixture(); let checks = 0;
  f.checkRead.mockImplementation(async () => {
    if (++checks === 2) { renameSync(source, join(root, "old-source.ts")); writeFileSync(source, "different identity"); }
    return null;
  });
  await expect(f.dispatch(input(source), ctx)).rejects.toThrow(/refused/i);
  expect(f.sync).not.toHaveBeenCalled();
  await f.dispatch(input(source), ctx); expect(f.sync).toHaveBeenCalledOnce();
});
it("uses only read LSP method names, bounded source and output, without writing the project", async () => {
  const f = fixture(Array.from({ length: 2100 }, () => ({ uri: uri(source), range })));
  const result = await f.dispatch(input(source, "references"), ctx);
  expect(f.request.mock.calls[0]).toEqual(["textDocument/references", { textDocument: { uri: uri(source) }, position: { line: 0, character: 1 }, context: { includeDeclaration: true } }, 20_000]);
  expect(result.kind === "hits" && result.hits.length).toBe(2000);
  expect(f.sync.mock.calls[0]?.[2]).toBe("export const value = 42;\n");
  writeFileSync(source, "a".repeat(2 * 1024 * 1024 + 1));
  await expect(f.dispatch(input(source), ctx)).rejects.toThrow(/refused/i);
  expect(f.sync).toHaveBeenCalledOnce();
});
it("does not return server error text or source content after cancellation", async () => {
  const f = fixture(); f.request.mockRejectedValueOnce(Error(uri(outside)));
  await expect(f.dispatch(input(source), ctx)).rejects.toThrow(/^LSP read request failed\.$/);
  const aborted = { ...ctx, signal: AbortSignal.abort() };
  await expect(f.dispatch(input(source), aborted)).rejects.toThrow(/cancel/i);
  expect(f.request).toHaveBeenCalledOnce();
});
it.runIf(process.platform === "win32")("uses real Windows 8.3 and case aliases for scope and protected inputs", async () => {
  const short = execFileSync("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    `$f=New-Object -ComObject Scripting.FileSystemObject; $f.GetFolder('${root.replaceAll("'", "''")}').ShortPath`], { encoding: "utf8" }).trim();
  expect(short).toMatch(/~/);
  const f = fixture(); await f.dispatch(input(join(short.toUpperCase(), "SOURCE FILE.TS")), ctx);
  expect(f.sync.mock.calls[0]?.[0]).toBe(source);
  await expect(f.dispatch(input(join(short, "input private.ts")), ctx)).rejects.toThrow(/refused/i);
});

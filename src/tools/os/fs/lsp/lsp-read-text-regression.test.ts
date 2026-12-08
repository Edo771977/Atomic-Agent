import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLspReadDispatch } from "./lsp-read-dispatch.js";
import type { ToolContext } from "../../../tool-registry.js";

let base: string, root: string, source: string, outside: string;
const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "lsp text fixture ")));
  root = join(base, "nested project"); mkdirSync(root);
  source = join(root, "source.ts"); outside = join(base, "outside file.ts");
  writeFileSync(source, "export const fixture = 1;"); writeFileSync(outside, "inert fixture");
});
afterEach(() => { vi.restoreAllMocks(); rmSync(base, { recursive: true, force: true }); });
function fixture(contents: string[]) {
  const uri = pathToFileURL(source).href;
  const ctx: ToolContext = { workingDir: root, sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
  const sync = vi.fn();
  const request = vi.fn(async (method: string): Promise<unknown> => method === "textDocument/definition" ? [{ uri, range }] : { contents });
  const protectedInputs = vi.fn((): string[] => []);
  const deps = { transport: { sync, request }, checkRead: vi.fn(async () => null), protectedInputs, readRoots: () => [root], maskOutput: (s: string) => s };
  const dispatch = createLspReadDispatch(deps);
  const run = (action = "hover", file = source) => dispatch({ action, uri: pathToFileURL(file).href, line: 0, character: 0, languageId: "typescript" }, ctx);
  return { run, sync, request, protectedInputs };
}
it("keeps common hover code, slash prose, packages, fractions and web URLs", async () => {
  const contents = ["```ts\nfunction f(): void // ok\n```", "Returns true/false", "See https://example.com", "plain",
    "a/b", "// comment", "react/jsx-runtime", "@scope/pkg", "Expected 1/2 arguments", "a / b", "1 / 2"];
  expect(await fixture(contents).run()).toEqual({ kind: "hover", text: contents.join("\n\n") });
});
it("keeps nonexistent anchored paths and masks only existing outside tokens with surrounding prose", async () => {
  const missing = join(base, "missing.ts"), uri = pathToFileURL(outside).href;
  const contents = [`Missing '${missing}'`, "Cannot find module './missing'.", "Try ../missing", `Not found ${pathToFileURL(missing).href}`,
    `before '${outside}' after`, `see ${uri} after`, `bare ${outside} after`];
  expect(await fixture(contents).run()).toEqual({ kind: "hover", text: [...contents.slice(0, 4), "before '[path]' after", "see [path] after", "bare [path] after"].join("\n\n") });
});
it("recognizes quoted path tokens without requiring whitespace before the quote", async () => {
  expect(await fixture([`path='${outside}'; plain`]).run()).toEqual({ kind: "hover", text: "path='[path]'; plain" });
});
it("refuses hard links when protected inventory contains a directory before sync or request, accepting a normal file", async () => {
  const secrets = join(root, "secrets"); mkdirSync(secrets);
  const key = join(secrets, "key.ts"), alias = join(root, "alias.ts");
  writeFileSync(key, "inert protected fixture"); linkSync(key, alias);
  const f = fixture(["ordinary"]); f.protectedInputs.mockReturnValue([secrets]);
  await expect(f.run("definition", alias)).rejects.toThrow(/refused/i);
  expect(f.sync).not.toHaveBeenCalled(); expect(f.request).not.toHaveBeenCalled();
  await f.run("definition"); expect(f.sync).toHaveBeenCalledOnce(); expect(f.request).toHaveBeenCalledOnce();
});
it("returns a null hover when definition is unsupported without requesting hover or exposing the server error", async () => {
  const f = fixture(["ordinary"]); f.request.mockRejectedValueOnce(Object.assign(Error("fixture unsupported method"), { code: -32601 }));
  expect(await f.run()).toEqual({ kind: "hover", text: null });
  expect(f.request.mock.calls.map(call => call[0])).toEqual(["textDocument/definition"]);
});

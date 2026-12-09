import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLspReadDispatch } from "./lsp-read-dispatch.js";
import type { ToolContext } from "../../../tool-registry.js";
import { maskLspText } from "./lsp-safe-text.js";

vi.mock("node:fs", async original => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, statSync: vi.fn(actual.statSync) };
});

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
it.each([
  ["uri=", "", "uri=[path]"], ["[", "]", "[[path]]"], ["<", ">", "<[path]>"],
  ["see:", "", "see:[path]"], ["jar:", "", "jar:[path]"], ["zip", "", "[path]"],
])("masks a file URI adjacent to punctuation or another scheme: %s", async (prefix, suffix, expected) => {
  expect(await fixture([prefix + pathToFileURL(outside).href + suffix]).run()).toEqual({ kind: "hover", text: expected });
});
it.each(["vscode-remote://ssh/fixture/secret.ts", "custom+scheme://host/fixture/secret.ts"])("masks opaque non-web URI without a filesystem lookup: %s", async value => {
  const admit = vi.fn(async () => ({ path: source })); vi.mocked(statSync).mockClear();
  expect(await maskLspText(value, source, admit)).toBe("[path]");
  expect(statSync).not.toHaveBeenCalled(); expect(admit).not.toHaveBeenCalled();
});
it("keeps a normal scoped file URI after punctuation and preserves a Markdown closing parenthesis", async () => {
  expect(await fixture(["uri=" + pathToFileURL(source).href, "[x](" + pathToFileURL(outside).href + "#L1)"]).run()).toEqual({ kind: "hover", text: "uri=" + pathToFileURL(source).href + "\n\n[x]([path])" });
});
it.each(["const total = price / quantity + " + "someVeryLongIdentifierName".repeat(12), "... Did you mean ./" + "x".repeat(260) + " ok"])("preserves ordinary long prose when a lookup reports ENAMETOOLONG: %s", async value => {
  const stat = vi.mocked(statSync), real = stat.getMockImplementation()!;
  const error = Object.assign(Error("inert long-name lookup"), { code: "ENAMETOOLONG" });
  stat.mockImplementation(() => { throw error; });
  try { expect(await maskLspText(value, source, async () => ({ path: source }))).toBe(value); }
  finally { stat.mockImplementation(real); }
});
it("bounds adversarial field probes at 64 and completes below 200 ms without exposing unchecked paths", async () => {
  const stat = vi.mocked(statSync), real = stat.getMockImplementation()!;
  const missing = Object.assign(Error("inert missing lookup"), { code: "ENOENT" });
  stat.mockClear(); stat.mockImplementation(() => { throw missing; });
  try {
    const started = performance.now();
    const answer = await maskLspText("/a ".repeat(1000), source, async () => ({ path: source }));
    const elapsed = performance.now() - started;
    expect(answer).toBe("[path]"); expect(stat.mock.calls.length).toBeLessThanOrEqual(64);
    expect(elapsed).toBeLessThan(200);
  } finally { stat.mockImplementation(real); }
});
it("shares a 512-probe text budget across every field of a response", async () => {
  const f = fixture(Array(100).fill("/a ".repeat(20))), stat = vi.mocked(statSync), real = stat.getMockImplementation()!;
  const missing = Object.assign(Error("inert missing lookup"), { code: "ENOENT" });
  let probes = 0;
  stat.mockImplementation(((file: Parameters<typeof statSync>[0], options?: Parameters<typeof statSync>[1]) => {
    if (String(file).startsWith("/a")) { probes++; throw missing; }
    return real(file, options as never);
  }) as typeof statSync);
  try {
    const answer = await f.run(); expect(answer.kind).toBe("hover");
    expect(probes).toBeGreaterThan(0); expect(probes).toBeLessThanOrEqual(512);
    expect(JSON.stringify(answer)).not.toContain("/a");
  } finally { stat.mockImplementation(real); }
});
it("masks an oversized candidate without probing or admitting it", async () => {
  vi.mocked(statSync).mockClear();
  const admit = vi.fn(async () => ({ path: source }));
  expect(await maskLspText("/" + "x".repeat(4096), source, admit)).toBe("[path]");
  expect(statSync).not.toHaveBeenCalled(); expect(admit).not.toHaveBeenCalled();
});


it.each(['"', "'", "`"])("masks an unterminated quoted absolute path with %s and keeps ordinary prose", async quote => {
  expect(await fixture([`see ${quote}${outside}`]).run()).toEqual({ kind: "hover", text: `see ${quote}[path]` });
  const ordinary = 'a/b // 1/2 react/jsx-runtime https://example.test';
  expect(await fixture([ordinary]).run()).toEqual({ kind: "hover", text: ordinary });
});


it.each(['"', "'", "`"])("masks the longest existing quoted prefix with suffixes in hover and diagnostics: %s", async quote => {
  for (const suffix of [":12:3", ":12", " is here", ":line", ", details"]) {
    const text = `see ${quote}${outside}${suffix}${quote} ok`;
    const f = fixture([text]); const hover = await f.run();
    expect(hover.kind === "hover" ? hover.text : "").toBe(`see ${quote}[path]${suffix}${quote} ok`);
    f.request.mockImplementation(async method => method === "textDocument/diagnostic" ? { items: [{ range, message: text }] } : []);
    const diagnostic = await f.run("diagnostics");
    expect(diagnostic.kind === "diagnostics" ? diagnostic.diagnostics[0]?.message : "").toBe(`see ${quote}[path]${suffix}${quote} ok`);
  }
});
it("keeps common quoted text and an in-scope relative path readable while masking a quoted file URI fragment", async () => {
  mkdirSync(join(root, "src")); writeFileSync(join(root, "src", "a.ts"), "ordinary");
  const normal = '"src/a.ts:12:3" "a/b" "1/2" "react/jsx-runtime" "https://x.y/z" `plain` and more';
  const text = normal + ` "${pathToFileURL(outside).href}#L3"`;
  const f = fixture([text]); const expected = normal + ' "[path]"';
  expect(await f.run()).toMatchObject({ kind: "hover", text: expected });
  f.request.mockImplementation(async () => ({ items: [{ range, message: text }] }));
  expect(await f.run("diagnostics")).toMatchObject({ kind: "diagnostics", diagnostics: [{ message: expected }] });
});
it("masks a Windows drive prefix with a line suffix using inert metadata", async () => {
  const stat = vi.mocked(statSync), real = stat.getMockImplementation()!;
  const inert = real(outside, { bigint: true });
  stat.mockImplementation(((path: unknown, options: unknown) => String(path).endsWith(String.raw`C:\x\y.ts`) ? inert : real(path as never, options as never)) as never);
  try { expect(await maskLspText(String.raw`see "C:\x\y.ts:3:1" ok`, source, async () => { throw Error("outside"); })).toBe('see "[path]:3:1" ok'); }
  finally { stat.mockImplementation(real); }
});

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildLspTool } from "./lsp-tool.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../../../prompt/tool-descriptors.js";
import { isWorkerVisibleTool } from "../../../fusion/worker-tool-policy.js";
import type { ToolContext } from "../../../tool-registry.js";
let base: string, root: string, source: string, ctx: ToolContext;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "LSP catalog ")));
  root = join(base, "nested project"); mkdirSync(root); mkdirSync(join(root, ".git"));
  source = join(root, "file with spaces.ts"); writeFileSync(source, "export const value = 42;");
  ctx = { workingDir: base, sessionId: "owner", stepIndex: 0, signal: new AbortController().signal };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
const args = () => ({ action: "definition", uri: pathToFileURL(source).href, languageId: "typescript", line: 0, character: 1 });
function fixture() {
  const stop = vi.fn(), request = vi.fn(async () => null);
  const openTransport = vi.fn(async () => ({ transport: { sync: vi.fn(), request }, stop }));
  const checkRead = vi.fn(async () => null);
  const tool = buildLspTool({ checkRead, protectedInputs: () => [], skipSession: () => false, skipRoot: () => false, openTransport });
  return { tool, openTransport, request, stop, checkRead };
}
it("advertises a closed stable schema and keeps workers excluded", () => {
  const d = DEFAULT_TOOL_DESCRIPTORS.find(d => d.name === "os.code.lsp");
  expect(d?.argsJsonSchema).toMatchObject({ additionalProperties: false, required: ["action", "uri", "languageId", "line", "character"] });
  expect(isWorkerVisibleTool("os.code.lsp")).toBe(false);
});
it("accepts TypeScript in a nested project with spaces and stops its transport", async () => {
  const f = fixture(); const r = await f.tool.run(args(), ctx);
  expect(r.status).toBe("ok"); expect(r.summary).toContain('"result":null');
  expect(f.openTransport).toHaveBeenCalledOnce(); expect(f.stop).toHaveBeenCalledOnce();
});
it("accepts a source symlink inside the workspace", async () => {
  const alias = join(root, "alias"); symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir"); source = join(alias, "file with spaces.ts");
  const f = fixture(); expect((await f.tool.run(args(), ctx)).status).toBe("ok");
});
it.each(["extra", "line", "action"])("refuses malformed %s before starting a server", async field => {
  const f = fixture(); const input = { ...args(), [field]: field === "line" ? -1 : "invalid" };
  await expect(f.tool.run(input, ctx)).rejects.toThrow(); expect(f.openTransport).not.toHaveBeenCalled();
});
it("refuses an outside source before starting a server", async () => {
  const f = fixture(); ctx.workingDir = root; source = join(base, "outside.ts"); writeFileSync(source, "ordinary source");
  await expect(f.tool.run(args(), ctx)).rejects.toThrow(); expect(f.openTransport).not.toHaveBeenCalled();
});
it("refuses a protected source before starting a server", async () => {
  const f = fixture(); f.checkRead.mockImplementation(async () => ({ tool: "os.code.lsp", status: "error", summary: "protected", details: {}, truncated: false }) as never);
  await expect(f.tool.run(args(), ctx)).rejects.toThrow(); expect(f.openTransport).not.toHaveBeenCalled();
});
it("settles cancellation halfway through and closes the transport", async () => {
  const f = fixture(), abort = new AbortController(); ctx.signal = abort.signal;
  f.request.mockImplementation(async () => { abort.abort(); return new Promise(() => {}); });
  await expect(f.tool.run(args(), ctx)).rejects.toThrow(/cancel/); expect(f.stop).toHaveBeenCalledOnce();
});

it("stops a late transport after cancellation during startup", async () => {
  const f = fixture(), abort = new AbortController(); ctx.signal = abort.signal;
  let release!: () => void, started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const opening = new Promise<void>(resolve => { started = resolve; });
  f.openTransport.mockImplementation(async () => { started(); await waiting; return { transport: { sync: vi.fn(), request: f.request }, stop: f.stop }; });
  const result = f.tool.run(args(), ctx); await opening; abort.abort();
  await expect(result).rejects.toThrow(/cancel/); expect(f.stop).not.toHaveBeenCalled();
  release(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(f.stop).toHaveBeenCalledOnce(); expect(f.request).not.toHaveBeenCalled();
});

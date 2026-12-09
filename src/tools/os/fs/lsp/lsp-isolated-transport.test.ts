import { beforeEach, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import type { ApprovalGate } from "../../../../approval/approval-gate.js";
import { isolatedLspTransport } from "./lsp-isolated-transport.js";
const f = vi.hoisted(() => ({ capabilities: {} as Record<string, unknown>, stop: vi.fn(), request: vi.fn(), notify: vi.fn(), dispose: vi.fn(), start: vi.fn() }));
vi.mock("./lsp-process-lifecycle.js", () => ({ startIsolatedLspProcess: f.start }));
vi.mock("./lsp-servers.js", () => ({ serverForPath: () => ({ command: "inert", args: [], initializationOptions: {} }), findOnPath: () => "/inert" }));
vi.mock("./lsp-jsonrpc.js", () => ({ createJsonRpcConnection: () => ({ request: f.request, notify: f.notify, dispose: f.dispose }) }));
beforeEach(() => {
  vi.clearAllMocks(); f.capabilities = {};
  f.start.mockImplementation(async ({ recheck }) => { recheck(); return { child: { stdout: new PassThrough(), stdin: new PassThrough() }, stop: f.stop }; });
  f.request.mockImplementation(async method => method === "initialize" ? { capabilities: f.capabilities } : null);
});
async function open() {
  return isolatedLspTransport({} as ApprovalGate)("/project", "/project/source.ts", { workingDir: "/project", sessionId: "owner", stepIndex: 0, signal: new AbortController().signal }, () => {});
}
it.each(["definition", "hover"])("unsupported %s is a clear null without sending an unsupported request", async action => {
  const h = await open(); expect(await h.transport.request(`textDocument/${action}`, {}, 10)).toBeNull();
  expect(f.request).toHaveBeenCalledOnce(); h.stop(); expect(f.stop).toHaveBeenCalledOnce();
});
it("keeps supported ordinary definition and hover requests and closes the isolated lifecycle", async () => {
  f.capabilities = { definitionProvider: true, hoverProvider: {} };
  const h = await open(); await h.transport.request("textDocument/definition", {}, 10); await h.transport.request("textDocument/hover", {}, 10);
  expect(f.start).toHaveBeenCalledOnce(); expect(f.request).toHaveBeenCalledTimes(3); h.stop(); expect(f.dispose).toHaveBeenCalledOnce(); expect(f.stop).toHaveBeenCalledOnce();
});
it("starts nothing after live project admission changes", async () => {
  const recheck = () => { throw new Error("protected inventory changed"); };
  await expect(isolatedLspTransport({} as ApprovalGate)("/project", "/project/source.ts", { workingDir: "/project", sessionId: "owner", stepIndex: 0, signal: new AbortController().signal }, recheck)).rejects.toThrow(/inventory/);
  expect(f.request).not.toHaveBeenCalled();
});

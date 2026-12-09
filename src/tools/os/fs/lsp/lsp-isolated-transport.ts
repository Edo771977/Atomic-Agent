import { pathToFileURL } from "node:url";
import type { ApprovalGate } from "../../../../approval/approval-gate.js";
import type { ToolContext } from "../../../tool-registry.js";
import { createJsonRpcConnection } from "./lsp-jsonrpc.js";
import { startIsolatedLspProcess } from "./lsp-process-lifecycle.js";
import { findOnPath, serverForPath } from "./lsp-servers.js";
import type { LspToolOptions } from "./lsp-tool.js";

/** A request owns its process; no server or consent is reused across turns. */
export function isolatedLspTransport(approvals: ApprovalGate): LspToolOptions["openTransport"] {
  return async (root: string, source: string, ctx: ToolContext, recheck: () => void) => {
    const spec = serverForPath(source), binary = spec && findOnPath(spec.command);
    if (!spec || !binary) throw new Error("No installed language server supports this source.");
    const process = await startIsolatedLspProcess({ binary, args: spec.args, rootDir: root, sessionId: ctx.sessionId, approvals, signal: ctx.signal, recheck });
    const rpc = createJsonRpcConnection(process.child.stdout, process.child.stdin);
    const stop = () => { rpc.dispose(); process.stop(); };
    try {
      const initialized = await rpc.request<{ capabilities?: Record<string, unknown> }>("initialize", {
        processId: null, rootUri: pathToFileURL(root).href, capabilities: {}, initializationOptions: spec.initializationOptions,
      }, 20000, ctx.signal);
      const capabilities = initialized?.capabilities ?? {};
      rpc.notify("initialized", {});
      return { stop, transport: {
        sync(path: string, languageId: string, text: string) {
          rpc.notify("textDocument/didOpen", { textDocument: { uri: pathToFileURL(path).href, languageId, text, version: 1 } });
        },
        async request(method: string, params: unknown, timeout: number, signal?: AbortSignal) {
          const key = ({ "textDocument/definition": "definitionProvider", "textDocument/hover": "hoverProvider", "textDocument/references": "referencesProvider", "textDocument/documentSymbol": "documentSymbolProvider", "textDocument/diagnostic": "diagnosticProvider" } as Record<string, string>)[method];
          if (!key || !capabilities[key]) return null;
          return rpc.request(method, params, timeout, signal);
        },
      } };
    } catch (error) { stop(); throw error; }
  };
}

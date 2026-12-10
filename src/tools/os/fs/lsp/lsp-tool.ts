import { realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { isInside } from "../../../../approval/fanout-scope.js";
import type { ToolContext, ToolDefinition } from "../../../tool-registry.js";
import type { ReadTargetCheck } from "../../../read-scope/confine-reads.js";
import { createLspReadDispatch, type LspReadTransport } from "./lsp-read-dispatch.js";
import { findGitRoot } from "./lsp-servers.js";
import { LSP_TOOL_CONTRACT } from "./lsp-tool-contract.js";

export interface LspToolOptions {
  checkRead: ReadTargetCheck;
  protectedInputs(ctx: ToolContext): readonly string[];
  skipSession(id: string): boolean;
  skipRoot(root: string): boolean;
  /** Host-only factory; production uses only the isolated lifecycle. */
  openTransport(root: string, source: string, ctx: ToolContext, recheck: () => void): Promise<{ transport: LspReadTransport; stop(): void }>;
}
function scopedProjectRoot(source: string, roots: readonly string[]): string | null {
  const allowed = roots.map(root => realpathSync.native(root));
  const inside = (path: string) => allowed.some(root => isInside(root, path));
  const git = findGitRoot(dirname(source));
  if (git && inside(git)) return git;
  // A monorepo's Git root is not permission to widen the server's project.
  for (let folder = dirname(source); inside(folder); folder = dirname(folder)) {
    for (const marker of ["tsconfig.json", "package.json"]) {
      try {
        const path = realpathSync.native(join(folder, marker));
        if (isInside(folder, path) && inside(path) && statSync(path).isFile()) return folder;
      } catch (error) {
        if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
    if (dirname(folder) === folder) break;
  }
  return null;
}
export function buildLspTool(options?: LspToolOptions): ToolDefinition {
  return { name: LSP_TOOL_CONTRACT.name, description: LSP_TOOL_CONTRACT.description, readonly: true,
    untrustedOutput: "language server",
    async run(args, ctx) {
      const keys = ["action", "uri", "languageId", "line", "character"];
      if (Object.keys(args).some(k => !keys.includes(k)) ||
        !["definition", "references", "hover", "symbols", "diagnostics"].includes(String(args.action)) ||
        typeof args.uri !== "string" || typeof args.languageId !== "string" || !args.languageId.length || args.languageId.length > 64 ||
        ![args.line, args.character].every(n => Number.isSafeInteger(n) && (n as number) >= 0)) throw new Error("Invalid LSP read arguments.");
      if (!options || options.skipSession(ctx.sessionId)) throw new Error("LSP is unavailable for this session.");
      let opened: Awaited<ReturnType<LspToolOptions["openTransport"]>> | undefined;
      let finished = false;
      let document: [string, string, string] | undefined;
      const roots = () => [ctx.workingDir, ...(ctx.readRoots ?? [])];
      const transport: LspReadTransport = {
        sync: (...doc) => { document = doc; },
        async request(method, params, timeout, signal) {
          if (!opened) {
            // The dispatcher has already admitted and read a pinned source.
            const source = document?.[0]; if (!source) throw new Error("LSP source is unavailable.");
            const root = scopedProjectRoot(source, roots());
            if (!root || !roots().some(r => isInside(realpathSync.native(r), root)) || options.skipRoot(root)) throw new Error("LSP project is outside the permitted roots.");
            // A server can index its whole project: never launch over protected inputs.
            for (const input of options.protectedInputs(ctx)) {
              if (isInside(root, input)) throw new Error("LSP project contains protected inputs.");
            }
            const recheck = () => {
              if (scopedProjectRoot(source, roots()) !== root || !roots().some(r => isInside(realpathSync.native(r), root)) || options.skipRoot(root)) throw new Error("LSP project admission changed.");
              for (const input of options.protectedInputs(ctx)) if (isInside(root, input)) throw new Error("LSP project contains protected inputs.");
            };
            opened = await options.openTransport(root, source, ctx, recheck);
            recheck();
            if (finished || ctx.signal.aborted) { opened.stop(); throw new Error("LSP read cancelled."); }
            opened.transport.sync(...document!);
          }
          return opened.transport.request(method, params, timeout, signal);
        },
      };
      const dispatch = createLspReadDispatch({ transport, checkRead: options.checkRead,
        protectedInputs: () => options.protectedInputs(ctx), readRoots: roots,
        maskOutput: value => ctx.maskToolOutput?.(value) ?? value });
      try {
        const answer = await dispatch(args, ctx);
        return { tool: LSP_TOOL_CONTRACT.name, status: "ok", summary: JSON.stringify(answer), details: {}, truncated: answer.truncated === true };
      } finally { finished = true; opened?.stop(); }
    },
  };
}

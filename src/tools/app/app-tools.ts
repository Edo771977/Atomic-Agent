/** Model tools store bytes; opening is an explicit, isolated sidecar UI operation. */
import { createHash } from "node:crypto";
import { requireApproval, type DangerousToolOptions } from "../../approval/dangerous-tool.js";
import { withApprovalPresentation } from "../../approval/approval-presentation.js";
import { knownSecretsFromEnv, maskSecrets } from "../../error-reporting/secret-detector.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import type { ToolContext, ToolDefinition } from "../tool-registry.js";
import type { createAppReader } from "./app-reader.js";
import type { createAppWriter } from "./app-writer.js";
import { openAppRenderer } from "./app-renderer.js";
import { isAppId } from "./app-format.js";
import { APP_TOOL_DESCRIPTORS, appArgsValid } from "./app-tool-contract.js";
export { APP_TOOL_DESCRIPTORS } from "./app-tool-contract.js";
export class AppContentChangedError extends Error { constructor() { super("Local app changed; a new approval is required."); } }
export interface AppToolsDependencies {
  enabled: () => boolean;
  reader: ReturnType<typeof createAppReader>;
  writer: ReturnType<typeof createAppWriter>;
  approval: DangerousToolOptions;
  executablePath: () => string | null;
  admit?: (ctx: ToolContext) => Promise<ToolContext>;
  maskOutput?: (text: string) => string;
  memoryEnabled?: (ctx: ToolContext) => boolean;
  /** Trusted host-only test seams, never model arguments/configuration. */
  platform?: () => string;
  render?: typeof openAppRenderer;
}
const active = (deps: AppToolsDependencies, ctx: ToolContext) => {
  ctx.signal.throwIfAborted(); if (deps.enabled() !== true) throw Error("Local apps are disabled.");
  if (ctx.incognito || deps.memoryEnabled?.(ctx) === false) throw Error("Local app memory is disabled in this session.");
};
const presentation = <T>(deps: AppToolsDependencies, run: () => Promise<T>) => withApprovalPresentation({ beginWait: () => () => {}, captureMask: () => deps.maskOutput ?? (text => maskSecrets(text, knownSecretsFromEnv())) }, run);
export function buildAppTools(deps: AppToolsDependencies): ToolDefinition[] {
  if (deps.enabled() !== true) return [];
  return APP_TOOL_DESCRIPTORS.map(d => ({ name: d.name, description: d.summary, readonly: d.name === "app.list" || d.name === "app.read", untrustedOutput: "Local app store",
    async run(args, ctx) { return presentation(deps, async () => {
      active(deps, ctx); if (!appArgsValid(d.name, args)) throw Error("Local app arguments refused: use the closed schema.");
      const call = await deps.admit?.(ctx) ?? ctx; active(deps, call);
      const result = d.name === "app.list" ? await deps.reader.list(call) : d.name === "app.read" ? await deps.reader.read(args.id, call) :
        d.name === "app.create" ? await deps.writer.create(args.id, args.name, args.html, call) : d.name === "app.update" ? await deps.writer.update(args.id, args.name, args.html, call) : await deps.writer.delete(args.id, call);
      active(deps, call); return compressToolResult({ tool: d.name, status: "ok", output: JSON.stringify(result ?? { completed: true }) });
    }); } }));
}
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function createAppUiOpener(deps: AppToolsDependencies) {
  return async (id: string, ctx: ToolContext) => presentation(deps, async () => {
    active(deps, ctx); if (!isAppId(id)) throw Error("Local app id refused.");
    if ((deps.platform?.() ?? process.platform) !== "linux") throw Error("App opening requires Linux with verified network isolation.");
    const call = await deps.admit?.(ctx) ?? ctx; active(deps, call);
    const initial = await deps.reader.read(id, call, true); if (initial.kind !== "app") throw Error("Local app is unavailable.");
    const hash = digest(initial);
    await requireApproval(deps.approval, { sessionId: call.sessionId, tool: "app.open", category: "trust_config", workdir: call.workingDir,
      reason: "Render these exact local app bytes in the isolated Linux preview; no input or runtime bridge", preview: `app ${id}; sha256 ${hash}` }, call.signal, true);
    active(deps, call); if (digest(await deps.reader.read(id, call, true)) !== hash) throw new AppContentChangedError();
    const executablePath = deps.executablePath(); if (!executablePath) throw Error("An installed native Chromium executable is required.");
    const handle = await (deps.render ?? openAppRenderer)({ id, html: initial.html, executablePath, signal: call.signal, onReady: () => {} });
    try {
      active(deps, call); const image = await handle.preview(); active(deps, call);
      if (!Buffer.isBuffer(image) || image.length > 524288 || image[0] !== 255 || image[1] !== 216 || image[2] !== 255) throw Error("App preview exceeds its bounded JPEG contract.");
      return Object.freeze({ mimeType: "image/jpeg" as const, base64: image.toString("base64") });
    } finally { await handle.close(); }
  });
}

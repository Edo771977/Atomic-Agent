import type { UserLlmProviderEntry } from "../config/llm-config.js";
import type { ToolContext } from "../tools/tool-registry.js";

/** Image egress is separate from the text packer's legacy-local fallback.
 * Old automatic local defaults are removed by config migration/import;
 * a remaining provider/model setting or trusted explicit turn mode is a choice.
 */
export function resolveVisionLocalOnly(
  ctx: Pick<ToolContext, "modelMode" | "modelModeSource" | "model">,
  entry: Pick<UserLlmProviderEntry, "modelMode" | "modelModes"> | undefined,
  providerModel: string | undefined,
): boolean {
  if (ctx.modelMode !== undefined) {
    return ctx.modelMode === "local" && ctx.modelModeSource !== "legacy";
  }
  return (entry?.modelModes?.[ctx.model ?? providerModel ?? ""] ?? entry?.modelMode) === "local";
}

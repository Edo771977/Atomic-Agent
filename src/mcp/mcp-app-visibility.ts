/** First MCP Apps slice: catalog visibility only. No UI capability or resource IO. */
export function mcpToolAudience(meta: unknown): "model" | "app" | "malformed" {
  if (meta === undefined || meta === null) return "model";
  if (typeof meta !== "object" || Array.isArray(meta)) return "malformed";
  const ui = (meta as Record<string, unknown>).ui;
  if (ui === undefined) return "model";
  if (ui === null || typeof ui !== "object" || Array.isArray(ui)) return "malformed";
  if (!Object.hasOwn(ui, "visibility")) return "model";
  const visibility = (ui as Record<string, unknown>).visibility;
  if (!Array.isArray(visibility) || visibility.length > 2 || !visibility.every(value => value === "model" || value === "app")) return "malformed";
  return visibility.includes("model") ? "model" : "app";
}

export function isModelVisibleMcpTool(meta: unknown): boolean {
  return mcpToolAudience(meta) === "model";
}

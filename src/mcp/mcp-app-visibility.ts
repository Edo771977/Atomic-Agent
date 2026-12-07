/** First MCP Apps slice: catalog visibility only. No UI capability or resource IO. */
export function isModelVisibleMcpTool(meta: unknown): boolean {
  if (meta === undefined || meta === null) return true;
  if (typeof meta !== "object" || Array.isArray(meta)) return false;
  const ui = (meta as Record<string, unknown>).ui;
  if (ui === undefined) return true;
  if (ui === null || typeof ui !== "object" || Array.isArray(ui)) return false;
  if (!Object.hasOwn(ui, "visibility")) return true;
  const visibility = (ui as Record<string, unknown>).visibility;
  return Array.isArray(visibility) && visibility.length <= 2 &&
    visibility.every(value => value === "model" || value === "app") && visibility.includes("model");
}

import type { ToolRegistry } from "../../tools/tool-registry.js";
import type { ToolDescriptor } from "../../prompt/stable-prefix.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { resolveToolName } from "../tool-name-resolution.js";
import { inspectToolText, type ToolTextInspector } from "../../llm/grammar/tool-text-analysis.js";

const NAMESPACES = new Set([...DEFAULT_TOOL_DESCRIPTORS.map(d => d.name.split(".")[0]), "mcp"]);
const ARG_KEYS = ["arguments", "args", "parameters", "action_input"];
export function toolSchemaArguments(args: Record<string, unknown>): boolean {
  const parameters = args.parameters;
  return parameters !== null && typeof parameters === "object" && !Array.isArray(parameters) &&
    "type" in parameters && parameters.type === "object" && "properties" in parameters &&
    Object.keys(args).every(key => ["description", "parameters", "strict"].includes(key));
}

/** Recognition never authorizes dispatch. The same candidates are used at every text size. */
export function callLike(text: string, registry?: Pick<ToolRegistry, "has" | "list">, _descriptors: readonly ToolDescriptor[] = [], inspect: ToolTextInspector = inspectToolText): boolean {
  const names = new Map<string, string | null>();
  for (const call of inspect(text).candidates) {
    if (call.schema) continue;
    if (!names.has(call.name)) names.set(call.name, registry ? resolveToolName(call.name, registry) : null);
    if (call.complete && call.keys.size === 1 && (names.get(call.name) ?? call.name) === "reply") continue;
    if (call.keys.has("tool") || call.keys.has("function") || call.keys.has("tool_calls")) return true;
    const known = names.get(call.name) ?? (call.name.includes(".") && NAMESPACES.has(call.name.split(".")[0]) ? call.name : null);
    if (known && (ARG_KEYS.some(key => call.keys.has(key)) || !call.complete || [...call.keys].some(key => key !== call.identity))) return true;
  }
  return false;
}

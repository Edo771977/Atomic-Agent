import { strongerUnknownToolSource, type UnregisteredToolSource } from "../../llm/reliability/unregistered-tool-source.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { AMBIGUOUS_TOOL_NAME, inspectToolName } from "../tool-name-resolution.js";
import { unregisteredToolNameClass } from "./unknown-tool.js";

const catalog = new Map(DEFAULT_TOOL_DESCRIPTORS.map(descriptor => [descriptor.name, descriptor]));
/** Diagnostic only: a match here never admits a call to a tool. */
export function classifyUnregisteredToolNames(
  emitted: readonly string[], advertised: readonly { name: string }[], registered: readonly { name: string }[],
): UnregisteredToolSource {
  const offered = new Map(advertised.map(descriptor => [descriptor.name, descriptor]));
  const known = new Map<string, { name: string }>([...catalog, ...offered, ...registered.map(definition => [definition.name, definition] as const)]);
  const definitions = [...known.values()];
  const nameCatalog = { has: (name: string) => known.has(name), list: () => definitions };
  const classify = (name: string): UnregisteredToolSource => {
    const canonical = inspectToolName(name, nameCatalog);
    if (canonical === AMBIGUOUS_TOOL_NAME) return "ambiguous_name";
    if (canonical !== null && offered.has(canonical)) return "prompt_advertised";
    if (canonical !== null && catalog.has(canonical)) return "gated_off";
    // A name alone cannot show whether a server or tool is missing.
    return unregisteredToolNameClass(name, []) === "mcp_like" ? "mcp_unresolved" : "not_in_catalog";
  };
  return emitted.reduce<UnregisteredToolSource>((source, name) => strongerUnknownToolSource(source, classify(name)), "not_in_catalog");
}

const SOURCES = ["prompt_advertised", "gated_off", "mcp_unresolved", "ambiguous_name", "not_in_catalog"] as const;

export type UnregisteredToolSource = typeof SOURCES[number];

export function isUnregisteredToolSource(value: unknown): value is UnregisteredToolSource {
  return typeof value === "string" && SOURCES.some(source => source === value);
}

const priority: Record<UnregisteredToolSource, number> = {
  prompt_advertised: 4, gated_off: 3, mcp_unresolved: 2, ambiguous_name: 1, not_in_catalog: 0,
};

export function strongerUnknownToolSource(a: UnregisteredToolSource, b: UnregisteredToolSource): UnregisteredToolSource {
  return priority[b] > priority[a] ? b : a;
}

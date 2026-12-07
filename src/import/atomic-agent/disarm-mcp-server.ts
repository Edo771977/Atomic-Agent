import type { McpServerConfig } from "../../mcp/mcp-types.js";

/**
 * ATO-2473: an MCP server from another Atomic Agent data folder runs a
 * command on this computer, and that folder may be someone else's or
 * tampered with. So it arrives switched off, with the source's own
 * approval and trust choices dropped (`approval`, `trust`,
 * `trustedReadOnlyTools`), the way a shared setup bundle imports it
 * and the local-only egress assertion. The fork applies this to stdio and
 * remote transports alike. The operator reviews executable/endpoint and
 * credentials before enabling the entry; no setup-share importer is assumed.
 */
export function disarmImportedMcpServer(entry: Record<string, unknown>): McpServerConfig {
  const server: Record<string, unknown> = { ...entry, enabled: false };
  delete server.approval;
  delete server.trust;
  delete server.trustedReadOnlyTools;
  // local is an egress trust assertion, so the operator must set it again too.
  delete server.local;
  return server as unknown as McpServerConfig;
}

/** The report line for a server that came over switched off. */
export const IMPORTED_MCP_OFF_REASON =
  "imported MCP server is disabled; review its command or endpoint and credentials, then enable it after operator review";

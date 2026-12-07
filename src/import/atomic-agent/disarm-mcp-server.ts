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
export function disarmImportedMcpServer(entry: Record<string, unknown>, migrateSecrets = false): McpServerConfig {
  const server: Record<string, unknown> = { ...entry, enabled: false };
  delete server.approval;
  delete server.trust;
  delete server.trustedReadOnlyTools;
  // local is an egress trust assertion, so the operator must set it again too.
  delete server.local;
  if (!migrateSecrets) {
    delete server.env;
    if (server.transport && typeof server.transport === "object" && !Array.isArray(server.transport)) {
      const transport = { ...server.transport } as Record<string, unknown>;
      delete transport.headers;
      server.transport = transport;
    }
  }
  return server as unknown as McpServerConfig;
}

/** The report line for a server that came over switched off. */
export const IMPORTED_MCP_OFF_REASON =
  "imported MCP server is disabled; review its command or endpoint and credentials, then enable it after operator review";

/** Field names only: neither previews nor executed imports reveal credential values. */
export function importedMcpReason(entry: Record<string, unknown>, migrateSecrets: boolean): string {
  const omitted: string[] = [];
  if (!migrateSecrets) {
    const env = entry.env;
    if (env && typeof env === "object" && !Array.isArray(env)) {
      omitted.push(...Object.keys(env).map(key => "env." + key));
    }
    const transport = entry.transport as Record<string, unknown> | undefined;
    const headers = transport?.headers;
    if (headers && typeof headers === "object" && !Array.isArray(headers)) {
      omitted.push(...Object.keys(headers).map(key => "transport.headers." + key));
    }
  }
  const dropped = ["approval", "trust", "trustedReadOnlyTools", "local"]
    .filter(field => Object.hasOwn(entry, field));
  const parts = [IMPORTED_MCP_OFF_REASON];
  if (dropped.length) parts.push("omitted source trust fields: " + dropped.join(", ") +
    "; check them in config.json, then add them yourself through the protected configuration path after review");
  if (omitted.length) parts.push("omitted (secrets off): " + omitted.join(", "));
  return parts.join("; ");
}

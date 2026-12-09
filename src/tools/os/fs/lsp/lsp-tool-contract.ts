/** Import-free catalog contract; lifecycle consent is approval-gated and solo. */
export const LSP_TOOL_CONTRACT = {
  name: "os.code.lsp", readonly: true, resourceClass: "approval_gated",
  description: "Read definitions, references, hover, symbols or diagnostics through a separately approved, closed-network language server. No server is installed. Positions are zero-based. Unsupported definition or hover returns null.",
  descriptor: {
    name: "os.code.lsp", tier: "rare",
    compact: { tier: "rare", summary: "Read code through an approved isolated LSP server." },
    summary: "Read code with an explicitly approved isolated language server: definition, references, hover, symbols or diagnostics. Zero-based positions; no installation or writes.",
    argsSchema: '{ action: "definition" | "references" | "hover" | "symbols" | "diagnostics", uri: string, languageId: string, line: number, character: number }',
  },
  argsJsonSchema: {
    type: "object", properties: {
      action: { type: "string", enum: ["definition", "references", "hover", "symbols", "diagnostics"] },
      uri: { type: "string", maxLength: 32768 }, languageId: { type: "string", minLength: 1, maxLength: 64 },
      line: { type: "integer", minimum: 0 }, character: { type: "integer", minimum: 0 },
    }, required: ["action", "uri", "languageId", "line", "character"], additionalProperties: false,
  },
} as const;

# Provider import credential filter

Status: current
Owner: src/setup-share/

The first setup-sharing slice adds only pure configuration redaction and a bounded bundle-format validator. No command, archive reader/writer, export or import is wired. `buildShareableConfig` accepts a plain JSON-data tree, at most 256 KiB of string/key bytes, depth 12 and 20,000 values. Accessors, cycles and reserved prototype keys refuse before traversal. Credential inventories are capped at 512 values.

The redactor reuses the shared masker for known/opaque credentials and preserves the existing provider-destination filter. It strips key helpers, blanks env/header values and secret argv operands, removes URL fragments/query values, disables every MCP entry and discards inherited MCP authority. Remote MCP URLs retain only their origin; provider paths outside fixed preset origins are redacted (the existing destination filter may remove the URL entirely). Telegram tokens and scheme-less user info are detected too. MCP/transport, provider and persona sections use explicit field allow-lists; persona names use the configuration pattern, and duplicate server/provider identities refuse. Secret operands include PAT, bearer, password and short authorization headers; numeric secret values are blanked, and env-name fields accept only uppercase variable names, recursively. Provider and persona names cannot carry detected credentials. This is a conservative filter, not a proof that arbitrary personal free text is suitable for sharing; later export requires operator review.

The format validator accepts version 1 only, checks entry/per-file/aggregate limits, and refuses duplicate/case-aliased paths, traversal, special Windows names and malformed metadata. Manifest objects reject unknown fields, require canonical UTC ISO timestamps and safe skill/agent names, and compare the skill/agent/memory inventory to listed files; declared config sections require config.json. The validator cannot compare section names against config.json bytes until the import slice supplies those bytes. It grants no filesystem access and unpacks nothing. Future export must enforce actual bytes, canonical destinations and protected-input/state rules; future import additionally needs person-bound consent, transactional rollback and MCP disarm.

`known-provider-env.ts` continues to classify credential destinations for the Atomic Agent configuration importer.

Unknown or foreign destinations are removed by the filter and their provider entries are withheld by the importer. Credential helper commands and unknown key-variable names are discarded. This provides no confirmation or unlock API.

Checks: npx vitest run src/setup-share src/import/atomic-agent.

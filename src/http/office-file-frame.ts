import type { CompressedToolResult } from "../compressor/result-compressor.js";
import type { OfficePublicationScope } from "../tools/os/office/office-publication.js";

/** ATO-2518: only a successful builtin publication in this request/call can
 * name a file. Serializable details, summaries and MCP results confer no proof.
 */
export function officeFileFrame(result: CompressedToolResult, scope?: OfficePublicationScope, stepIndex = -1, batchIndex = -1) {
  return scope?.frame(result, stepIndex, batchIndex) ?? {};
}

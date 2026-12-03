import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { activePolicy } from "../../policy/policy-active.js";
import { policyCallRefusal } from "../../policy/policy-enforce.js";
import { validateExportFile, writeExportFile } from "../../session/chat-export-file.js";
import { requireFsApproval, type FsDangerousToolOptions } from "../os/fs/fs-require-approval.js";
import type { ToolContext } from "../tool-registry.js";

export type ResearchSave = { path: string } | { notSaved: string };
export const RESEARCH_REPORT_BYTES = 48_000;

/** Use the protected #281 writer for an exclusive, generated Markdown path. */
export async function saveResearchReport(
  options: FsDangerousToolOptions, ctx: ToolContext, report: string, verifyOwner: (ctx: ToolContext) => void,
): Promise<ResearchSave> {
  ctx.signal.throwIfAborted();
  if (ctx.incognito === true || ctx.toolFilter?.("os.fs.write") === false) return { notSaved: "report writing is unavailable in this turn" };
  if (Buffer.byteLength(report, "utf8") > RESEARCH_REPORT_BYTES) return { notSaved: "the report exceeds the publish size limit" };
  try {
    const directory = realpathSync.native(ctx.workingDir);
    const path = join(directory, `research-${randomUUID()}.md`);
    const allowed = () => realpathSync.native(ctx.workingDir) === directory
      && policyCallRefusal(activePolicy(), "os.fs.write", { path }, directory) === null
      && validateExportFile(path, false, [directory]) === null;
    if (!allowed()) return { notSaved: "the report destination is not authorized" };
    await requireFsApproval(options, {
      kind: "write", paths: [path], sessionId: ctx.sessionId, tool: "research.deep",
      reason: "publish the research report as a new Markdown file",
      preview: path, workingDir: directory, affectedResources: [path],
      ...(options.trustConfigPaths === undefined ? {} : { trustConfigPaths: options.trustConfigPaths }),
    }, ctx.signal);
    ctx.signal.throwIfAborted();
    verifyOwner(ctx);
    if (!allowed()) return { notSaved: "the report destination is no longer authorized" };
    return writeExportFile(path, report, false, [directory]) === null
      ? { path }
      : { notSaved: "the protected writer could not create the report" };
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    return { notSaved: "the protected writer did not publish the report" };
  }
}

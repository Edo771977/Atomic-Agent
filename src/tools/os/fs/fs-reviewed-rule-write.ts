import { appendFile, open, writeFile } from "node:fs/promises";
import { pathRuleObservation } from "../../../session/reviewed-path-rule.js";
import type { ToolContext } from "../../tool-registry.js";

/** Only an eligible reviewed turn needs the identity of the descriptor that wrote the final target. */
export async function writeForReviewedRule(ctx: ToolContext, path: string, text: string, append = false) {
  const observe = pathRuleObservation(ctx, path);
  if (!observe) {
    if (append) await appendFile(path,text,"utf8");
    else await writeFile(path,text,"utf8");
    return undefined;
  }
  const handle = await open(path, append ? "a" : "w");
  try {
    await handle.writeFile(text,"utf8");
    return await observe(handle);
  } finally { await handle.close(); }
}

import type { ToolRegistry } from "../tools/tool-registry.js";
import { ToolNameIndex } from "../tools/tool-name-index.js";

/**
 * Resolve a tool name the model emitted to one the registry holds.
 *
 * Qualified names carry dots — `fusion.delegate`, `os.fs.write` — and
 * the OpenAI wire format forbids them, so they travel as `__` and come
 * back through `nameUnescape`. A model that writes the escaped form
 * from memory rather than copying it gets the separator wrong, and the
 * near miss is not a typo in the usual sense: every character of the
 * name is right.
 *
 * That cost a real session its entire turn. The model emitted
 * `fusion_delegate`, one underscore short of the escape, twice; the
 * membership check in the step executor throws for the whole batch, so
 * a 30-minute turn ended with `reason=failed` over a separator.
 *
 * The candidates are deliberately narrow — separator confusion, case,
 * and wrapping the model or its chat template added. This is not fuzzy
 * matching: `os.fs.write` must never resolve to `os.fs.trash` because
 * the two are close. Every character of the tool's own name must be
 * there, in order; only separators, case and wrapping may differ, and
 * the form must point at exactly one registered tool. Anything else is
 * still unknown and gets the error result naming the closest tools
 * (`policies/unknown-tool.ts`).
 */
export function resolveToolName(
  name: string,
  registry: Pick<ToolRegistry, "has" | "list"> & Partial<Pick<ToolRegistry, "resolveName">>,
): string | null {
  return registry.resolveName ? registry.resolveName(name) : new ToolNameIndex(registry.list().map(tool => tool.name)).resolve(name);
}

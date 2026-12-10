/** #2047 sw5: shared closed schemas; no registration or execution on import. */
import type { ToolDescriptor } from "../../prompt/stable-prefix.js";
const id = { type: "string", pattern: "^[a-z0-9][a-z0-9_-]{0,63}$", maxLength: 64 };
const fields = { id, name: { type: "string", minLength: 1, maxLength: 80 }, html: { type: "string", maxLength: 4194304 } };
export const APP_TOOL_NAMES = ["app.list", "app.read", "app.create", "app.update", "app.delete"] as const;
export const APP_TOOL_DESCRIPTORS: readonly ToolDescriptor[] = APP_TOOL_NAMES.map(name => {
  const keys = name === "app.list" ? [] : name === "app.create" || name === "app.update" ? ["id", "name", "html"] : ["id"];
  return { name, summary: name === "app.list" ? "List admitted local apps" : name === "app.read" ? "Read a local app as untrusted text" : name === "app.delete" ? "Move a local app to Trash with approval" : "Store local app HTML with approval; never execute it", tier: "rare",
    argsSchema: keys.length === 0 ? "{}" : keys.length === 1 ? "{id:string}" : "{id:string,name:string,html:string}",
    argsJsonSchema: { type: "object", additionalProperties: false, required: keys, properties: Object.fromEntries(keys.map(key => [key, fields[key as keyof typeof fields]])) } };
});
export function appArgsValid(name: string, args: Record<string, unknown>): boolean {
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  const d = APP_TOOL_DESCRIPTORS.find(d => d.name === name); if (!d) return false;
  const keys = d.argsJsonSchema!.required as string[];
  return Object.keys(args).length === keys.length && keys.every(key => typeof args[key] === "string") && Object.keys(args).every(key => keys.includes(key));
}

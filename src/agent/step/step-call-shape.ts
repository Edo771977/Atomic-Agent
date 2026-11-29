import type { ToolRegistry } from "../../tools/tool-registry.js";
import type { ToolDescriptor } from "../../prompt/stable-prefix.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { resolveToolName } from "../tool-name-resolution.js";

const NAMESPACES = new Set([...DEFAULT_TOOL_DESCRIPTORS.map(d => d.name.split(".")[0]), "mcp"]);
const CALL_KEYS = new Set(["tool", "function", "tool_calls"]);
const ARG_KEYS = new Set(["arguments", "args", "parameters", "action_input"]);
const SCAN_CHARS = 256 * 1024;
interface Frame { object: boolean; keys: string[]; name: string; args: boolean; pendingKey: string; schema: boolean; schemaContext: boolean; parameterOwner?: Frame }

export function toolSchemaArguments(args: Record<string, unknown>): boolean {
  const parameters = args.parameters;
  return "description" in args || (parameters !== null && typeof parameters === "object" && !Array.isArray(parameters) &&
    ("type" in parameters || "properties" in parameters));
}

/** Recognition only: registration/schema checks here never authorize dispatch. */
export function callLike(text: string, registry?: Pick<ToolRegistry, "has" | "list">, _descriptors: readonly ToolDescriptor[] = []): boolean {
  const names = new Map<string, string | null>();
  const identity = (name: string): string | null => {
    if (!names.has(name)) names.set(name, registry ? resolveToolName(name, registry) : null);
    return names.get(name) ?? (name.includes(".") && NAMESPACES.has(name.split(".")[0]) ? name : null);
  };
  const named = (frame: Frame): boolean => {
    if (frame.schema || frame.schemaContext || frame.keys.includes("description")) return false;
    const name = identity(frame.name);
    if (!name) return false;
    if (frame.args) return true;
    const flat = frame.keys.filter(key => key !== "name" && key !== "action");
    // An unknown field or absent schema makes a registered flat call
    // malformed; it does not turn its contents into ordinary prose.
    return flat.length > 0;
  };
  const scan = (part: string, endsText: boolean, depth: number): boolean => {
    const stack: Frame[] = [];
    const keySeen = (top: Frame, key: string, from: number): boolean => {
      if (CALL_KEYS.has(key) && !top.schemaContext) return true;
      top.keys.push(key);
      top.pendingKey = key;
      if (top.parameterOwner && (key === "type" || key === "properties")) top.parameterOwner.schema = true;
      if (ARG_KEYS.has(key)) top.args = true;
      if (key === "name" || key === "action") {
        const at = skipSpace(part, from);
        if (part[at] === '"' || part[at] === "'") {
          const to = stringEnd(part, at);
          top.name = part.slice(at + 1, to - 1);
        }
      }
      return false;
    };
    let previous = "";
    for (let i = 0; i < part.length;) {
      const ch = part[i]!;
      if (ch === "{" || ch === "[") {
        const parent = stack[stack.length - 1];
        const parameterOwner = ch === "{" && parent?.pendingKey === "parameters" ? parent : undefined;
        stack.push({ object: ch === "{", keys: [], name: "", args: false, pendingKey: "", schema: false,
          schemaContext: parent?.schemaContext === true || parameterOwner !== undefined, parameterOwner });
      }
      else if (ch === "}" || ch === "]") {
        let top: Frame | undefined;
        do { top = stack.pop(); if (top?.object && named(top)) return true; }
        while (top && top.object !== (ch === "}"));
      } else if (ch === '"' || (ch === "'" && previous.length > 0 && "{,: [".includes(previous))) {
        const end = stringEnd(part, i);
        const top = stack[stack.length - 1];
        const colon = skipSpace(part, end);
        if (top?.object && part[end - 1] === ch && part[colon] === ":") {
          if (keySeen(top, part.slice(i + 1, end - 1), colon + 1)) return true;
        } else if (depth < 3 && ch === '"' && !top?.schemaContext && !top?.keys.includes("description")) {
          try {
            const decoded: unknown = JSON.parse(part.slice(i, end));
            if (typeof decoded === "string" && scan(decoded, true, depth + 1)) return true;
          } catch { /* A prose quote is not necessarily a JSON string. */ }
        }
        previous = ch;
        i = end;
        continue;
      }
      const top = stack[stack.length - 1];
      if (top?.object && (previous === "{" || previous === ",") && /[A-Za-z_$]/.test(ch)) {
        let end = i + 1;
        while (end < part.length && /[A-Za-z0-9_$]/.test(part[end]!)) end++;
        const colon = skipSpace(part, end);
        if (part[colon] === ":" && keySeen(top, part.slice(i, end), colon + 1)) return true;
        previous = part[end - 1]!;
        i = end;
        continue;
      }
      if (!/\s/.test(ch)) previous = ch;
      i++;
    }
    return endsText && stack.some(top => top.object && !top.schema && !top.schemaContext && !top.keys.includes("description") && identity(top.name) !== null && (top.args || top.keys[0] === "name"));
  };
  if (!text.includes("{")) return false;
  if (text.length <= SCAN_CHARS) return scan(text, true, 0);
  // Beyond the structural budget match an actual registered identity.
  // Unrelated name/args words in prose do not establish a call shape.
  for (const match of text.matchAll(/["']?\b(?:tool|name)["']?\s*:\s*(["'])([^"'\\\r\n]+)\1/g)) {
    if (registry ? resolveToolName(match[2]!, registry) !== null : identity(match[2]!) !== null) return true;
  }
  return scan(text.slice(0, SCAN_CHARS), false, 0);
}
function skipSpace(text: string, from: number): number { while (from < text.length && /\s/.test(text[from]!)) from++; return from; }
function stringEnd(text: string, from: number): number {
  const quote = text[from];
  let i = from + 1;
  while (i < text.length) {
    if (text[i] === "\\") i += 2;
    else if (text[i++] === quote) return i;
    else if (text[i - 1] === "\n" && quote === "'") break;
  }
  return i;
}

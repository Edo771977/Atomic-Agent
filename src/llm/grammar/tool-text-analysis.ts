export interface ToolCandidate {
  name: string;
  identity: string;
  keys: ReadonlySet<string>;
  start: number;
  end: number;
  complete: boolean;
  schema: boolean;
}
export interface JsonSpan { start: number; end: number; depth: number; kind: "array" | "object" }
export interface ToolTextAnalysis { candidates: ToolCandidate[]; spans: JsonSpan[]; sawOpen: boolean }
export type ToolTextInspector = (text: string) => ToolTextAnalysis;
type ToolTextAnalyzer = (text: string, depth?: number, inspectChild?: ToolTextInspector) => ToolTextAnalysis;

/** Explicit ownership: one inspection of each identical text during a step. */
export function createToolTextInspector(inspect: ToolTextAnalyzer = inspectToolText): ToolTextInspector {
  const cache = new Map<string, ToolTextAnalysis>();
  const analyze = (text: string, depth = 0): ToolTextAnalysis => {
    let result = cache.get(text);
    if (!result) { result = inspect(text, depth, child => analyze(child, depth + 1)); cache.set(text, result); }
    return result;
  };
  return analyze;
}

interface Frame {
  start: number; object: boolean; keys: Set<string>; name: string; identity: string;
  identities: Record<string, unknown>;
  pending: string; description: boolean; schemaTypeObject: boolean; schemaProperties: boolean; schemaContext: boolean;
  parameterOwner?: Frame;
}

/** A lexical pass shared by format admission, prose detection and parser root selection. */
export function inspectToolText(text: string, depth = 0, inspectChild?: ToolTextInspector): ToolTextAnalysis {
  const result: ToolTextAnalysis = { candidates: [], spans: [], sawOpen: false };
  const stack: Frame[] = [];
  const named: { frame: Frame; candidate: ToolCandidate }[] = [];
  const finish = (frame: Frame, end: number, complete: boolean): void => {
    frame.identity = toolCallIdentityKey(frame.identities);
    frame.name = toolCallIdentity(frame.identities);
    if (!frame.object || !(frame.identity || frame.keys.has("function") || frame.keys.has("tool_calls"))) return;
    const candidate: ToolCandidate = { name: frame.name, identity: frame.identity,
      keys: frame.keys, start: frame.start, end, complete, schema: false };
    result.candidates.push(candidate);
    named.push({ frame, candidate });
  };
  const keySeen = (frame: Frame, key: string, from: number): void => {
    frame.keys.add(key);
    frame.pending = key;
    if (key === "action_input") frame.identities.action_input = true;
    if (key === "description") frame.description = true;
    if (frame.parameterOwner && key === "properties") frame.parameterOwner.schemaProperties = true;
    if (frame.parameterOwner && key === "type") {
      const at = skipSpace(text, from);
      const end = stringEnd(text, at);
      frame.parameterOwner.schemaTypeObject = text.slice(at + 1, end - 1) === "object";
    }
    if (key === "tool" || key === "name" || key === "action") {
      const at = skipSpace(text, from);
      if (text[at] === '"' || text[at] === "'") {
        const end = stringEnd(text, at);
        frame.identities[key] = text.slice(at + 1, end - 1);
      }
    }
  };
  let previous = "";
  for (let i = 0; i < text.length;) {
    const ch = text[i]!;
    if (ch === "{" || ch === "[") {
      result.sawOpen = true;
      const parent = stack[stack.length - 1];
      const parameterOwner = ch === "{" && parent?.pending === "parameters" ? parent : undefined;
      stack.push({ start: i, object: ch === "{", keys: new Set(), name: "", identity: "", identities: {}, pending: "",
        description: false, schemaTypeObject: false, schemaProperties: false,
        schemaContext: parent?.schemaContext === true || parameterOwner !== undefined, parameterOwner });
    } else if (ch === "}" || ch === "]") {
      const frame = stack.pop();
      if (frame?.object === (ch === "}")) {
        finish(frame, i + 1, true);
        result.spans.push({ start: frame.start, end: i + 1, depth: stack.length, kind: frame.object ? "object" : "array" });
      } else {
        if (frame) finish(frame, i, false);
        for (const open of stack) finish(open, i, false);
        stack.length = 0;
      }
    } else if (ch === '"' || (ch === "'" && previous.length > 0 && "{,: [".includes(previous))) {
      const end = stringEnd(text, i);
      const frame = stack[stack.length - 1];
      const colon = skipSpace(text, end);
      if (frame?.object && text[end - 1] === ch && text[colon] === ":") keySeen(frame, text.slice(i + 1, end - 1), colon + 1);
      else if (depth < 3 && ch === '"' && !frame?.schemaContext && !frame?.description) {
        const token = text.slice(i, end);
        if (token.includes("{")) {
          try {
            const decoded: unknown = JSON.parse(token);
            if (typeof decoded === "string") for (const candidate of (inspectChild ? inspectChild(decoded) : inspectToolText(decoded, depth + 1)).candidates) {
              result.candidates.push({ ...candidate, start: i, end });
            }
          } catch { /* Prose quotes need not be JSON strings. */ }
        }
      }
      previous = ch; i = end; continue;
    } else {
      const frame = stack[stack.length - 1];
      if (frame?.object && (previous === "{" || previous === ",") && /[A-Za-z_$]/.test(ch)) {
        let end = i + 1;
        while (end < text.length && /[A-Za-z0-9_$]/.test(text[end]!)) end++;
        const colon = skipSpace(text, end);
        if (text[colon] === ":") keySeen(frame, text.slice(i, end), colon + 1);
        previous = text[end - 1]!; i = end; continue;
      }
    }
    if (!/\s/.test(ch)) previous = ch;
    i++;
  }
  for (const frame of stack) finish(frame, text.length, false);
  for (const { frame, candidate } of named) candidate.schema = frame.schemaContext ||
    (frame.schemaTypeObject && frame.schemaProperties && [...frame.keys].every(key => ["name", "tool", "description", "parameters", "strict"].includes(key)));
  return result;
}

/** Same identity order for parsed objects and lexical candidates. */
export function toolCallIdentity(value: Record<string, unknown>): string {
  const key = toolCallIdentityKey(value);
  return key ? (value[key] as string).trim() : "";
}
export function toolCallIdentityKey(value: Record<string, unknown>): string {
  for (const key of ["tool", "name", ...("action_input" in value ? ["action"] : [])]) {
    if (typeof value[key] === "string" && value[key].trim()) return key;
  }
  return "";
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

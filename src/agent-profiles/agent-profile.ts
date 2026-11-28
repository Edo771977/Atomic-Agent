import { parse as parseYaml } from "yaml";

/**
 * A named subagent profile (ATO-566): a role the planner hands a delegated
 * task to by name. A profile is a markdown file with YAML frontmatter, the
 * format Claude Code (`.claude/agents/*.md`), Goose and pi use:
 *
 *   ---
 *   name: review
 *   description: Reads a change and reports problems
 *   model: review          # optional: a fusion role, a model name, or inherit
 *   tools: os.fs.read, Grep # optional allowlist; absent = the worker default
 *   ---
 *   The system prompt for the worker.
 *
 * Unknown frontmatter keys (`color`, ...) are ignored so files written for
 * other agents load unchanged.
 */
export type AgentProfileSource = "builtin" | "user" | "project" | "settings" | "plugin";

export interface AgentProfile {
  /** Lower-cased; `plugin:agent` for a plugin's profile. */
  name: string;
  description: string;
  /** The body: instructions the worker reads before its task. */
  prompt: string;
  /** As written; resolved against the run mode by the delegate. */
  model?: string;
  /**
   * The tool allowlist as written (our names, `prefix.*`, or Claude names).
   * Absent: the worker keeps its usual tools.
   */
  tools?: string[];
  source: AgentProfileSource;
  /** The file it came from; absent for a built-in or a settings entry. */
  file?: string;
  /** Source-relative label for model-visible rejection warnings. */
  sourceLabel?: string;
}

/** Bounds a profile file: a brief, not a document. */
export const MAX_PROFILE_FILE_BYTES = 64 * 1024;
/** Bounds the prompt pasted into every worker brief that names the profile. */
export const MAX_PROFILE_PROMPT_CHARS = 16_000;
export const MAX_PROFILE_DESCRIPTION_CHARS = 1_000;
export const MAX_PROFILE_TOOLS = 64;

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** `Code-Reviewer` → `code-reviewer`; null when it is not a usable name. */
export function normaliseProfileName(raw: string): string | null {
  const name = raw.trim().toLowerCase();
  return NAME_PATTERN.test(name) ? name : null;
}

export type ParsedProfileFile =
  | { ok: true; profile: Omit<AgentProfile, "source" | "file"> }
  | { ok: false; error: string };

function splitFrontmatter(text: string): { meta: string | null; body: string } | { error: string } {
  if (text.startsWith("\uFEFF")) text = text.slice(1);
  if (text.startsWith("\uFEFF")) return { error: "profile has more than one BOM" };
  if (/^(?:[ \t]*\n)+---[ \t]*(?:\n|$)/.test(text)) {
    return { error: "blank lines before frontmatter are not allowed" };
  }
  const opening = /^---[ \t]*(?:\n|$)/.exec(text);
  if (opening === null) return { meta: null, body: text };
  const rest = text.slice(opening[0].length);
  // Only a complete line is a fence: `---x` remains YAML or prompt text.
  const closing = /^---[ \t]*$/m.exec(rest);
  if (closing === null) return { error: "frontmatter is not closed with ---" };
  return { meta: rest.slice(0, closing.index), body: rest.slice(closing.index + closing[0].length).replace(/^\n+/, "") };
}

/** Names a failed file would claim; invalid YAML can reserve only its basename. */
export function profileFileRejectionNames(content: string | undefined, fallbackName: string): string[] {
  const names = new Set<string>();
  const fallback = normaliseProfileName(fallbackName);
  if (fallback !== null) names.add(fallback);
  if (content !== undefined) {
    const split = splitFrontmatter(content.replace(/\r\n/g, "\n"));
    if ("meta" in split && split.meta !== null) {
      try {
        const meta: unknown = parseYaml(split.meta);
        if (meta !== null && typeof meta === "object" && !Array.isArray(meta) && "name" in meta && typeof meta.name === "string") {
          const name = normaliseProfileName(meta.name);
          if (name !== null) names.add(name);
        }
      } catch { /* A malformed document has no reliable declared name. */ }
    }
  }
  return [...names];
}

/**
 * Parse and validate one profile file. Never throws: a broken file is a
 * diagnostic for the operator, never a failed turn. `fallbackName` (the
 * file name without `.md`) is used when the frontmatter names nothing.
 */
export function parseAgentProfileFile(
  content: string,
  fallbackName: string,
): ParsedProfileFile {
  if (Buffer.byteLength(content) > MAX_PROFILE_FILE_BYTES) {
    return { ok: false, error: `larger than ${MAX_PROFILE_FILE_BYTES / 1024} KiB` };
  }
  const parsed = parseProfileFrontmatter(content);
  if (!parsed.ok) return parsed;
  return validateProfileFields(parsed.meta, parsed.body, fallbackName);
}

/** Shared file format for person and plugin profiles, with caller-owned size limits. */
export function parseProfileFrontmatter(content: string):
  | { ok: true; meta: Record<string, unknown>; body: string }
  | { ok: false; error: string } {
  const split = splitFrontmatter(content.replace(/\r\n/g, "\n"));
  if ("error" in split) return { ok: false, error: split.error };
  let meta: Record<string, unknown> = {};
  if (split.meta !== null) {
    let parsed: unknown;
    try {
      parsed = parseYaml(split.meta);
    } catch (err) {
      return { ok: false, error: `frontmatter is not valid YAML: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (parsed !== null && parsed !== undefined) {
      if (typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "frontmatter must be a mapping of keys" };
      }
      meta = parsed as Record<string, unknown>;
    }
  }
  return { ok: true, meta, body: split.body };
}

/**
 * One entry of `llm.runMode.agentProfiles` (ATO-1667), as the config
 * parse leaves it: the key is the name, `prompt` is a file's body.
 * Structural, so this module does not depend on the config.
 */
export interface SettingsAgentProfileEntry {
  description?: string;
  prompt: string;
  model?: string;
  tools?: readonly string[];
}

/**
 * A settings entry checked by the same rules as a profile file
 * (ATO-1668), so a profile reads the same from either place. Never
 * throws; the config parse has already refused a bad entry, this only
 * guards a value that did not come through it.
 */
export function parseSettingsAgentProfile(name: string, entry: unknown): ParsedProfileFile {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    return { ok: false, error: "expected an object" };
  }
  const { prompt, ...meta } = entry as Record<string, unknown>;
  if (typeof prompt !== "string") return { ok: false, error: "prompt must be text" };
  return validateProfileFields({ ...meta, name }, prompt, name);
}

function validateProfileFields(
  meta: Record<string, unknown>,
  body: string,
  fallbackName: string,
): ParsedProfileFile {
  const problems: string[] = [];

  const rawName = meta.name === undefined || meta.name === null ? fallbackName : meta.name;
  const name = typeof rawName === "string" ? normaliseProfileName(rawName) : null;
  if (name === null) {
    problems.push(`name must be 1-64 letters, digits, "-" or "_" (got ${JSON.stringify(rawName)})`);
  }

  let description = "";
  if (meta.description !== undefined && meta.description !== null) {
    if (typeof meta.description !== "string") problems.push("description must be text");
    else if (meta.description.length > MAX_PROFILE_DESCRIPTION_CHARS) {
      problems.push(`description is longer than ${MAX_PROFILE_DESCRIPTION_CHARS} chars`);
    } else description = meta.description.trim();
  }

  let model: string | undefined;
  if (meta.model !== undefined && meta.model !== null) {
    if (typeof meta.model !== "string" || meta.model.trim().length === 0) {
      problems.push("model must be a non-empty string");
    } else model = meta.model.trim();
  }

  let tools: string[] | undefined;
  if (meta.tools !== undefined && meta.tools !== null) {
    const list = typeof meta.tools === "string"
      ? meta.tools.split(",")
      : Array.isArray(meta.tools) ? meta.tools : null;
    if (list === null || list.some((t) => typeof t !== "string")) {
      problems.push("tools must be a list of tool names or one comma-separated string");
    } else {
      const cleaned = [...new Set((list as string[]).map((t) => t.trim()).filter(Boolean))];
      if (cleaned.length > MAX_PROFILE_TOOLS) problems.push(`tools has more than ${MAX_PROFILE_TOOLS} entries`);
      // Keep explicit emptiness for admission to reject, never inherit all tools.
      else tools = cleaned;
    }
  }

  const prompt = body.trim();
  if (prompt.length === 0) problems.push("the body (the profile's instructions) is empty");
  else if (prompt.length > MAX_PROFILE_PROMPT_CHARS) {
    problems.push(`the body is ${prompt.length} chars; at most ${MAX_PROFILE_PROMPT_CHARS}`);
  }

  if (problems.length > 0 || name === null) return { ok: false, error: problems.join("; ") };
  return {
    ok: true,
    profile: {
      name,
      description,
      prompt,
      ...(model === undefined ? {} : { model }),
      ...(tools === undefined ? {} : { tools }),
    },
  };
}

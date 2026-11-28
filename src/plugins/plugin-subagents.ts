import { readFileSync, statSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { loadEnabledPlugins } from "./plugin-runtime.js";
import { isPartDisabled } from "./plugin-store.js";
import { basename, relative } from "node:path";
import { normaliseProfileName, parseSettingsAgentProfile, profileFileRejectionNames } from "../agent-profiles/agent-profile.js";

/**
 * A subagent profile from a plugin's `agents/*.md` (Claude format:
 * frontmatter `name`, `description`, `tools`, `model`; body = system prompt).
 * A Fusion task can name one as `plugin:agent` (ATO-566, see
 * `src/agent-profiles/`); the Plugins screen lists them.
 */
export interface PluginSubagentProfile {
  /** `plugin:agent` */
  name: string;
  plugin: string;
  description: string;
  /** Tool names as the plugin wrote them (Claude names); a hint, never a grant. */
  tools: string[];
  /** Only an absent field inherits the worker ceiling; empty is explicit. */
  toolsSpecified?: boolean;
  model?: string;
  prompt: string;
  file: string;
  sourceLabel?: string;
}

const MAX_AGENT_BYTES = 128 * 1024;

export function parseSubagentFile(content: string, fallbackName: string): Omit<PluginSubagentProfile, "plugin" | "file"> {
  const text = content.replace(/\r\n/g, "\n");
  let meta: Record<string, unknown> = {};
  let body = text;
  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---", 4);
    if (end !== -1) {
      const parsed = parseYaml(text.slice(4, end));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) meta = parsed as Record<string, unknown>;
      body = text.slice(end + 4).replace(/^\n+/, "");
    }
  }
  const name = typeof meta.name === "string" && meta.name.trim() ? meta.name.trim() : fallbackName;
  const checked = parseSettingsAgentProfile(name, { ...meta, prompt: body });
  if (!checked.ok) throw new Error(checked.error);
  return {
    name: checked.profile.name,
    description: checked.profile.description,
    tools: checked.profile.tools ?? [],
    toolsSpecified: Object.hasOwn(meta, "tools"),
    ...(checked.profile.model === undefined ? {} : { model: checked.profile.model }),
    prompt: body,
  };
}

export function listPluginSubagents(stateDir: string): { profiles: PluginSubagentProfile[]; diagnostics: string[]; rejections: Array<{ name: string; file: string; sourceLabel: string; reason: string }> } {
  const profiles: PluginSubagentProfile[] = [];
  const diagnostics: string[] = [];
  const rejections: Array<{ name: string; file: string; sourceLabel: string; reason: string }> = [];
  for (const { record, bundle } of loadEnabledPlugins(stateDir).plugins) {
    for (const agent of bundle.agents) {
      if (isPartDisabled(record, `agent:${agent.name}`)) continue;
      const sourceLabel = `plugin:${bundle.name}:${relative(bundle.root, agent.file).replaceAll("\\", "/")}`;
      let content: string | undefined;
      try {
        if (statSync(agent.file).size > MAX_AGENT_BYTES) throw new Error("larger than 128 KiB");
        content = readFileSync(agent.file, "utf8");
        const parsed = parseSubagentFile(content, agent.name);
        profiles.push({ ...parsed, name: `${bundle.name}:${parsed.name}`, plugin: bundle.name, file: agent.file, sourceLabel });
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        diagnostics.push(`plugin ${bundle.name} agent ${agent.name}: ${reason}`);
        const plugin = normaliseProfileName(bundle.name);
        if (plugin !== null) {
          for (const name of profileFileRejectionNames(content, basename(agent.file, ".md"))) {
            rejections.push({ name: `${plugin}:${name}`, file: agent.file, sourceLabel, reason });
          }
        }
      }
    }
  }
  return { profiles, diagnostics, rejections };
}

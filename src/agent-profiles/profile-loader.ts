import { readdirSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { ProjectTrustRecord } from "../config/skills-config.js";
import { instructionTrust, readProjectTrust } from "../skills/project-trust.js";
import { isWithinWorkspace, readWorkspaceFile } from "../skills/workspace-files.js";
import {
  MAX_PROFILE_FILE_BYTES,
  parseAgentProfileFile,
  parseSettingsAgentProfile,
  profileFileRejectionNames,
  type AgentProfile,
  type AgentProfileSource,
  type SettingsAgentProfileEntry,
} from "./agent-profile.js";
import { BUILTIN_AGENT_PROFILES } from "./builtin-profiles.js";
import { compileToolAllowlist } from "./profile-tools.js";

/**
 * Where profiles come from, and which one wins a name (ATO-566):
 *
 *   trusted project > user (`<stateDir>/agents/*.md`) > settings
 *   (`llm.runMode.agentProfiles`) > plugin > built-in
 *
 * A trusted project's copy wins, as in Claude Code: the repository knows
 * what its `review` should check. That needs the operator's yes for that
 * file; an untrusted one is never read, so the user's copy applies. A
 * project's files are read
 * from `.atomic-agent/agents/` and then `.claude/agents/` (Claude Code's
 * folder, so a repo set up for it works as is), and only after the
 * operator trusted that file for this folder: each file is an item of
 * the folder's trust question, keyed by its workspace-relative path like
 * an instruction file (`src/skills/docs/project-trust.md`). A pending or
 * declined file is not read past discovery.
 *
 * A settings entry (ATO-1668) is the user's too, so it sits right below
 * the user's files and is checked by the file rules.
 *
 * Plugin profiles are named `plugin:agent`, so they never collide with
 * the other sources. Discovery problems are diagnostics, never errors.
 */
export const USER_AGENT_DIR_NAME = "agents";
import { PROJECT_AGENT_DIRS } from "../config/project-instruction-paths.js";
export { PROJECT_AGENT_DIRS } from "../config/project-instruction-paths.js";
/** Files read per folder; a folder with more is cut there with a diagnostic. */
export const MAX_PROFILES_PER_DIR = 128;
/** Where a settings profile lives, for diagnostics: it has no file. */
export const SETTINGS_AGENT_PROFILES_KEY = "llm.runMode.agentProfiles";

export interface AgentProfileLoadOptions {
  /** Runtime catalog and worker ceiling; omitted by data-only callers. */
  toolPolicy?: { names: readonly string[]; allows: (name: string) => boolean };
  workingDir: string;
  /** The agent's state directory; user profiles live in `<stateDir>/agents`. */
  stateDir: string;
  /** User config holding `skills.projectTrust`, reread for live answers. */
  configFile: string;
  /** Trust answers at startup, used when the config cannot be reread. */
  startupTrust: readonly ProjectTrustRecord[] | undefined;
  /**
   * `llm.runMode.agentProfiles`, called on every load (ATO-1668). The
   * runtime passes `readSettingsAgentProfiles`, which rereads
   * `config.json`, so an edit applies on the next fan-out.
   */
  settingsProfiles?: () => Readonly<Record<string, SettingsAgentProfileEntry>> | undefined;
  /** Enabled plugins' profiles, already parsed (`listPluginSubagents`). */
  pluginProfiles?: () => readonly AgentProfile[] | AgentProfileBatch;
}

export interface AgentProfileRejection {
  name: string;
  source: AgentProfileSource;
  origin: string;
  sourceLabel?: string;
  reason: string;
}

export interface AgentProfileBatch {
  profiles: readonly AgentProfile[];
  rejections: readonly AgentProfileRejection[];
}

export function formatProfileRejection(rejection: AgentProfileRejection): string {
  return `agent profile ${rejection.name} from ${rejection.origin} was rejected: ${rejection.reason}`;
}

/** Keep absolute discovery paths in the log, outside model-visible output. */
export function formatVisibleProfileRejection(rejection: AgentProfileRejection): string {
  const label = rejection.sourceLabel ?? `${rejection.source}:${basename(rejection.origin)}`;
  const reason = rejection.reason.replaceAll(rejection.origin, label)
    .replaceAll(rejection.origin.replaceAll("\\", "/"), label);
  return formatProfileRejection({ ...rejection, origin: label, reason });
}

export interface AgentProfileSet {
  /** Every usable profile, by name. */
  profiles: AgentProfile[];
  get(name: string): AgentProfile | undefined;
  diagnostics: string[];
  rejections?: readonly AgentProfileRejection[];
  /** Project files not loaded because the folder has not trusted them. */
  withheld: string[];
}

function markdownFiles(dir: string, diagnostics: string[]): string[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".md")).sort();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") diagnostics.push(`${dir}: ${String(err)}`);
    return [];
  }
  if (names.length > MAX_PROFILES_PER_DIR) {
    diagnostics.push(`${dir}: more than ${MAX_PROFILES_PER_DIR} profiles; only the first ${MAX_PROFILES_PER_DIR} were read`);
    return names.slice(0, MAX_PROFILES_PER_DIR);
  }
  return names;
}

/**
 * A project folder's profile directory, resolved, or null when it is
 * missing or (through a symlink) lies outside the workspace.
 */
function projectDir(root: string, rel: string, diagnostics: string[]): string | null {
  let dir: string;
  try {
    dir = realpathSync(resolve(root, rel));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") diagnostics.push(`${rel}: ${String(err)}`);
    return null;
  }
  if (!isWithinWorkspace(root, dir)) {
    diagnostics.push(`${rel}: outside the workspace, not read`);
    return null;
  }
  return dir;
}

/** The user's profile folder, resolved; null when it does not exist. */
function resolvedUserDir(stateDir: string): string | null {
  try {
    return realpathSync(join(stateDir, USER_AGENT_DIR_NAME));
  } catch {
    return null;
  }
}

/**
 * Workspace-relative paths of the profile files a folder ships, for its
 * trust question. Nothing is read beyond the directory listing.
 */
export function listProjectAgentProfilePaths(workingDir: string, stateDir?: string): string[] {
  let root: string;
  try {
    root = realpathSync(workingDir);
  } catch {
    return [];
  }
  const userRoot = stateDir === undefined ? null : resolvedUserDir(stateDir);
  const ignored: string[] = [];
  const out: string[] = [];
  for (const rel of PROJECT_AGENT_DIRS) {
    const dir = projectDir(root, rel, ignored);
    if (dir === null || dir === userRoot) continue;
    for (const file of markdownFiles(dir, ignored)) out.push(`${rel}/${file}`);
  }
  return out;
}

function readProfile(
  root: string,
  path: string,
  source: AgentProfileSource,
  label: string,
  diagnostics: string[],
  reject: (rejection: AgentProfileRejection) => void,
): AgentProfile | null {
  const sourceLabel = `${source}:${source === "user" ? `${USER_AGENT_DIR_NAME}/` : ""}${label}`;
  try {
    const file = readWorkspaceFile(root, path, MAX_PROFILE_FILE_BYTES);
    if (file === null) return null;
    const parsed = parseAgentProfileFile(file.content, basename(path, ".md"));
    if (!parsed.ok) {
      const names = profileFileRejectionNames(file.content, basename(path, ".md"));
      for (const name of names) reject({ name, source, origin: path, sourceLabel, reason: parsed.error });
      if (names.length === 0) diagnostics.push(`agent profile ${label}: ${parsed.error}`);
      return null;
    }
    return { ...parsed.profile, source, file: file.path, sourceLabel };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const names = profileFileRejectionNames(undefined, basename(path, ".md"));
    for (const name of names) reject({ name, source, origin: path, sourceLabel, reason });
    if (names.length === 0) diagnostics.push(`agent profile ${label}: ${reason}`);
    return null;
  }
}

function profileSet(byName: Map<string, AgentProfile>, diagnostics: string[], withheld: string[], rejections: readonly AgentProfileRejection[] = []): AgentProfileSet {
  const profiles = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { profiles, get: (name) => byName.get(name.trim().toLowerCase()), diagnostics, withheld,
    ...(rejections.length === 0 ? {} : { rejections }) };
}

/** The built-ins alone: for a caller with no state directory (tests, embedders). */
export function builtinAgentProfileSet(): AgentProfileSet {
  return profileSet(new Map(BUILTIN_AGENT_PROFILES.map((p) => [p.name, p])), [], []);
}

export function loadAgentProfiles(options: AgentProfileLoadOptions): AgentProfileSet {
  const diagnostics: string[] = [];
  const withheld: string[] = [];
  const byName = new Map<string, AgentProfile>();
  const rejectedNames = new Set<string>();
  const rejections: AgentProfileRejection[] = [];
  const reject = (rejection: AgentProfileRejection): void => {
    diagnostics.push(formatProfileRejection(rejection));
    if (byName.has(rejection.name) || rejectedNames.has(rejection.name)) return;
    rejectedNames.add(rejection.name);
    rejections.push(rejection);
  };
  /** A file path, a settings key, or the source alone. */
  const origin = (p: AgentProfile): string =>
    p.file ?? (p.source === "settings" ? `${SETTINGS_AGENT_PROFILES_KEY}.${p.name}` : p.source);
  /** First one in wins; a later copy of the name is reported as shadowed. */
  const offer = (profile: AgentProfile): void => {
    if (rejectedNames.has(profile.name)) return;
    const existing = byName.get(profile.name);
    if (existing === undefined) {
      if (profile.tools?.length === 0) {
        reject({ name: profile.name, source: profile.source, origin: origin(profile), sourceLabel: profile.sourceLabel, reason: "empty tools list []" });
        return;
      }
      if (options.toolPolicy !== undefined && profile.tools !== undefined) {
        const compiled = compileToolAllowlist(profile.tools);
        const { names, allows } = options.toolPolicy;
        const selections = compiled.patterns.map(pattern => ({ pattern,
          matching: names.filter(name => pattern.endsWith(".*")
            ? name.startsWith(pattern.slice(0, -1)) : name === pattern),
        }));
        const invalidPatterns = selections.filter(({ pattern, matching }) =>
          (!pattern.endsWith(".*") && !allows(pattern))
          || (matching.length === 0 && profile.source !== "builtin")
          || matching.some(name => !allows(name))).map(selection => selection.pattern);
        const invalidTools = [...compiled.unknown, ...invalidPatterns];
        if (invalidTools.length > 0) {
          reject({ name: profile.name, source: profile.source, origin: origin(profile), sourceLabel: profile.sourceLabel,
            reason: `unknown or forbidden tool ${invalidTools.map(name => JSON.stringify(name)).join(", ")}` });
          return;
        }
        if (profile.source === "builtin") {
          const available = selections.filter(selection => selection.matching.length > 0).map(selection => selection.pattern);
          // Built-ins describe optional features too. Missing tools are removed,
          // but an empty result must not become an unrestricted default worker.
          profile = { ...profile, tools: available.length > 0 ? available : ["reply"] };
        }
      }
      byName.set(profile.name, profile);
      return;
    }
    if (profile.source !== "builtin") {
      diagnostics.push(`agent profile ${profile.name}: ${origin(profile)} is shadowed by ${origin(existing)}`);
    }
  };

  // Project profiles: only files this folder's operator trusted. Opened
  // in the home folder, `.atomic-agent/agents` IS the user's folder: it
  // is read below as the user's, not asked about as a project's.
  const userRoot = resolvedUserDir(options.stateDir);
  let root: string | null = null;
  try {
    root = realpathSync(options.workingDir);
  } catch (err) {
    diagnostics.push(`${options.workingDir}: ${String(err)}`);
  }
  if (root !== null) {
    const record = readProjectTrust(options.configFile, options.startupTrust, root);
    for (const rel of PROJECT_AGENT_DIRS) {
      const dir = projectDir(root, rel, diagnostics);
      if (dir === null || dir === userRoot) continue;
      for (const file of markdownFiles(dir, diagnostics)) {
        const item = `${rel}/${file}`;
        if (instructionTrust(record, item) !== "trusted") {
          withheld.push(item);
          continue;
        }
        const profile = readProfile(root, join(dir, file), "project", item, diagnostics, reject);
        if (profile !== null) offer(profile);
      }
    }
  }

  // User profiles: confined to the folder they resolve to.
  if (userRoot !== null) {
    for (const file of markdownFiles(userRoot, diagnostics)) {
      const profile = readProfile(userRoot, join(userRoot, file), "user", file, diagnostics, reject);
      if (profile !== null) offer(profile);
    }
  }

  if (options.settingsProfiles !== undefined) {
    try {
      for (const [key, entry] of Object.entries(options.settingsProfiles() ?? {})) {
        const parsed = parseSettingsAgentProfile(key, entry);
        if (!parsed.ok) {
          diagnostics.push(`agent profile ${SETTINGS_AGENT_PROFILES_KEY}.${key}: ${parsed.error}`);
          continue;
        }
        offer({ ...parsed.profile, source: "settings" });
      }
    } catch (err) {
      diagnostics.push(`settings agent profiles unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (options.pluginProfiles !== undefined) {
    try {
      const loaded = options.pluginProfiles();
      const batch: AgentProfileBatch = "profiles" in loaded ? loaded : { profiles: loaded, rejections: [] };
      for (const rejection of batch.rejections) reject(rejection);
      for (const profile of batch.profiles) offer({ ...profile, source: "plugin" });
    } catch (err) {
      diagnostics.push(`plugin agent profiles unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  for (const profile of BUILTIN_AGENT_PROFILES) offer(profile);

  return profileSet(byName, diagnostics, withheld, rejections);
}

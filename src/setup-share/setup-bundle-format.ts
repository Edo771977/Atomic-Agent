import { assertBoundedSetupData } from "./setup-data-bounds.js";

/**
 * ATO-1073: the shape of a shareable setup bundle, shared by the export
 * and import sides so both agree on what may be inside.
 *
 * A bundle is a `.tar.gz` (the same tar-stream + gzip the `atag data
 * backup` archive uses) with every entry under `atomic-agent-setup/`:
 *
 *   manifest.json      what is inside, what was redacted (always first)
 *   config.json        MCP servers, cloud providers, persona definitions; secrets blanked
 *   skills/<name>/...  the person's own skills (starter skills left out)
 *   agents/<name>.md   subagent profiles
 *   memory.sqlite      only with `--include-memory`
 *
 * Anything else is refused on import, however it got into the archive.
 */
export const BUNDLE_ROOT = "atomic-agent-setup";
export const BUNDLE_FORMAT = "atomic-agent-setup";
export const BUNDLE_VERSION = 1;
export const MANIFEST_NAME = "manifest.json";
export const CONFIG_NAME = "config.json";
export const MEMORY_NAME = "memory.sqlite";

/** One file in a skill or a profile; larger ones are left out on export and refused on import. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
/** The memory snapshot may be larger than any skill file. */
export const MAX_MEMORY_BYTES = 256 * 1024 * 1024;
/** The whole unpacked bundle, so a crafted archive cannot fill the disk. */
export const MAX_TOTAL_BYTES = 320 * 1024 * 1024;
export const MAX_ENTRIES = 5_000;

export interface SetupManifestFile {
  path: string;
  size: number;
}

export interface SetupManifest {
  format: typeof BUNDLE_FORMAT;
  version: number;
  createdAt: string;
  appVersion: string | null;
  contents: {
    skills: string[];
    agents: string[];
    mcpServers: string[];
    providers: string[];
    personas: string[];
    memory: boolean;
  };
  /** Config paths whose values were blanked; the recipient fills them in. */
  redacted: string[];
  /** Files left out on export (credential-looking names, over the size cap). */
  leftOut: string[];
  files: SetupManifestFile[];
}

/**
 * Names that hold credentials or local state even inside a skill folder
 * (Hermes filters exported profiles the same way, by file name).
 */
const CREDENTIAL_FILE_RE =
  /^(\.env(\..*)?|\.netrc|\.npmrc|\.pypirc|auth\.json|credentials?(\.json)?|.*token.*\.json|secrets?\.(json|ya?ml|toml|txt|env)|\.DS_Store|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|keystore|jks|sqlite|sqlite3|db)(-wal|-shm)?)$/i;
/** Folders that are installs, caches or VCS data, never part of a skill as written. */
const SKIPPED_DIRS = new Set([".git", "node_modules", ".venv", "venv", "__pycache__", ".cache"]);

export function isCredentialFileName(name: string): boolean {
  return CREDENTIAL_FILE_RE.test(name);
}

export function isSkippedDirName(name: string): boolean {
  return SKIPPED_DIRS.has(name);
}

const SAFE_SEGMENT = /^[A-Za-z0-9._@+ -]+$/;
const AGENT_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;

/**
 * Whether a bundle-relative path (no `atomic-agent-setup/` prefix) may be
 * unpacked: relative, no `..`, no backslash or drive letter, plain
 * segment characters, and under an allow-listed destination.
 */
export function isAllowedBundlePath(path: string): boolean {
  if (path.length === 0 || path.length > 512) return false;
  if (Buffer.byteLength(path, "utf8") > 512) return false;
  if (path.startsWith("/") || path.includes("\\") || /^[A-Za-z]:/.test(path)) return false;
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === ".." || !SAFE_SEGMENT.test(p))) return false;
  if (parts.some(p => /[. ]$/.test(p) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p))) return false;
  if (parts.length === 1) return parts[0] === MANIFEST_NAME || parts[0] === CONFIG_NAME || parts[0] === MEMORY_NAME;
  if (parts[0] === "agents") return parts.length === 2 && AGENT_FILE.test(parts[1]!);
  if (parts[0] === "skills") {
    if (parts.length < 3) return false;
    return !parts.some((p) => isSkippedDirName(p) || isCredentialFileName(p));
  }
  return false;
}

/** The skill folder name a `skills/<name>/...` path belongs to, else null. */
export function skillNameOf(path: string): string | null {
  const parts = path.split("/");
  return parts[0] === "skills" && parts.length >= 3 ? parts[1]! : null;
}

/** Validate a parsed manifest; returns the reason it is unusable, or null. */
export function manifestProblem(raw: unknown): string | null {
  try { assertBoundedSetupData(raw); } catch { return "manifest exceeds JSON data bounds"; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "manifest is not an object";
  const onlyKeys = (obj: object, allowed: readonly string[]): boolean => Object.keys(obj).every(key => allowed.includes(key));
  if (!onlyKeys(raw, ["format", "version", "createdAt", "appVersion", "contents", "redacted", "leftOut", "files"])) return "unknown manifest field";
  const m = raw as Partial<SetupManifest>;
  if (m.format !== BUNDLE_FORMAT) return "unsupported setup format";
  if (m.version !== BUNDLE_VERSION) return "unsupported setup version";
  if (typeof m.createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(m.createdAt) || !Number.isFinite(Date.parse(m.createdAt)) || new Date(m.createdAt).toISOString().replace(".000Z", "Z") !== m.createdAt.replace(".000Z", "Z")) return "invalid creation time";
  if (m.appVersion !== null && (typeof m.appVersion !== "string" || m.appVersion.length > 128)) return "invalid app version";
  if (!Array.isArray(m.files) || m.files.length > MAX_ENTRIES) return "invalid file list";
  let total = 0;
  const seen = new Set<string>();
  for (const f of m.files) {
    if (!f || !onlyKeys(f, ["path", "size"]) || typeof f.path !== "string" || !isAllowedBundlePath(f.path)) return "manifest lists a forbidden path";
    const path = f.path.toLowerCase();
    if (seen.has(path)) return "manifest lists duplicate or case-aliased paths";
    seen.add(path);
    const cap = f.path === MEMORY_NAME ? MAX_MEMORY_BYTES : MAX_FILE_BYTES;
    if (!Number.isSafeInteger(f.size) || f.size < 0 || f.size > cap) return "invalid file size";
    total += f.size;
    if (total > MAX_TOTAL_BYTES) return "manifest exceeds total byte limit";
  }
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_ENTRIES && v.every(x => typeof x === "string" && Buffer.byteLength(x, "utf8") <= 512);
  if (!strings(m.redacted) || !strings(m.leftOut)) return "invalid redaction metadata";
  const c = m.contents;
  if (!c || !strings(c.skills) || !strings(c.agents) || !strings(c.mcpServers) || !strings(c.providers) || !strings(c.personas) || typeof c.memory !== "boolean") return "invalid contents metadata";
  if (!onlyKeys(c, ["skills", "agents", "mcpServers", "providers", "personas", "memory"])) return "unknown contents field";
  const safeName = (name: string): boolean => name.length <= 128 && name !== "." && name !== ".." && SAFE_SEGMENT.test(name) && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name) && !isSkippedDirName(name) && !isCredentialFileName(name);
  if (![c.mcpServers, c.providers, c.personas].every(names => names.every(safeName))) return "invalid config identity";
  const safeMetadata = (value: string): boolean => value.length > 0 && !/[\u0000-\u001f\u007f-\u009f]/.test(value) && !value.includes("..") && !value.includes("\\") && !value.startsWith("/") && !/^[A-Za-z]:/.test(value);
  if (!m.redacted.every(value => safeMetadata(value) && !value.includes("/")) || !m.leftOut.every(safeMetadata)) return "invalid redaction path";
  if (!c.skills.every(safeName) || !c.agents.every(name => safeName(name) && AGENT_FILE.test(name + ".md"))) return "invalid skill or agent name";
  const unique = (names: string[]): boolean => new Set(names.map(name => name.toLowerCase())).size === names.length;
  if (![c.skills, c.agents, c.mcpServers, c.providers, c.personas].every(unique)) return "duplicate contents identity";
  const listedSkills = new Set(m.files.map(f => skillNameOf(f.path)).filter((name): name is string => name !== null));
  const listedAgents = new Set(m.files.filter(f => f.path.startsWith("agents/")).map(f => f.path.slice(7, -3)));
  const same = (names: string[], listed: Set<string>): boolean => names.length === listed.size && names.every(name => listed.has(name));
  if (!same(c.skills, listedSkills) || !same(c.agents, listedAgents) || c.memory !== seen.has(MEMORY_NAME)) return "contents and files disagree";
  if ((c.mcpServers.length || c.providers.length || c.personas.length) && !seen.has(CONFIG_NAME)) return "config contents require config.json";
  return null;
}

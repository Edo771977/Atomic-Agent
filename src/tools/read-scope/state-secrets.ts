import { globSync, lstatSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { isInside } from "../../approval/fanout-scope.js";
import { isTrustDirectoryEntry } from "../../config/config-file.js";
import { invocationsOf, NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "../os/shell-command-guard/command-segments.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { execWriteTargets, shellWriteTargets, type FindSelection, type WriteTargetScope } from "../os/shell-command-guard/write-targets.js";
import { expandShellGlobArgs } from "../os/shell/expand-shell-glob-args.js";
import { coerceShellArgs, needsShellInterpretation } from "../os/shell/shell-interpretation.js";
import { processSecretCommand } from "./process-secret-commands.js";
import { resolveUserPath } from "../os/expand-home.js";
import type { ToolContext } from "../tool-registry.js";
import { secretDirectoryHolding } from "./secret-directories.js";
import { canonical } from "./read-scope.js";
import { shellCommandLine, type ShellScopeEnv } from "./read-scope-shell.js";
import { READ_TOOL_TARGETS, isShellHttpUrl, localFileOfUrl, readTargetPaths } from "./read-scope-targets.js";

/**
 * The agent's own secret files, guarded on the way OUT (ATO-877).
 *
 * Writes to `config.json` and `.env` were always `trust_config`; reads
 * were not, and neither was a shell command. At level 4 the shell runs
 * unasked, so a prompt-injected `cat ~/.atomic-agent/.env` printed
 * every provider key into the transcript, and `sed -i … config.json`
 * could raise the approval level for the next boot without a question
 * (ATO-760). The environment filter (ATO-347) keeps keys out of a
 * child's environment; it cannot keep the child from opening the file.
 *
 * So a read-class tool whose target is one of these files, and a shell
 * command that names one, ask as `state_secret`: pinned at level 5 and
 * never grantable, like `trust_config`. The check runs at dispatch, in
 * the same registry wrapper as the read scope (`confine-reads.ts`), and
 * for every session whatever `agent.readScope` says.
 *
 * Read tools are checked exactly: the target is canonicalised, so a
 * symlink or a `..` detour to `.env` is caught. The shell check is
 * BEST-EFFORT, a token scan of the command line, not a parser: it sees
 * `~/…`, `$HOME/…`, `${HOME}/…`, `$ATOMIC_AGENT_STATE_DIR/…`, absolute
 * paths, paths relative to `cwd` (`cat .env` run inside the state
 * directory), quoted forms, globs (`~/.atomic-agent/*`) and the state
 * directory (or a folder of it that holds a secret) named as a whole —
 * `grep -r sk- ~/.atomic-agent`, `tar czf x.tgz ~/.atomic-agent`. It
 * does not see a path built at run time (`d=~/.atomic; cat ${d}-agent/.env`,
 * base64, a script file that opens it), or a recursive command run
 * inside the state directory without naming a path. Those are what
 * the remaining layers are for: the environment filter, and the output
 * masking of ATO-1077 (`src/tools/tool-output-secrets.ts`), which masks
 * the keys in whatever an approved read or a missed command prints.
 */

export interface StateSecrets {
  /** The agent's state directory (`config.paths.stateDir`). */
  stateDir: string;
  /**
   * Absolute files holding a secret or the trust config
   * (`getStateSecretPaths` in `src/config/config-file.ts`). Injected,
   * like `trustConfigPaths`: the tools layer never derives where the
   * agent keeps its keys. An entry ending in a path separator is a
   * directory of code the agent runs: a shell command naming anything
   * under it asks, a read tool does not (a skill's own files are meant
   * to be read).
   */
  files: readonly string[];
  /** Every descendant of a sign-in folder requires approval to read. */
  secretDirectories?: readonly string[];
  /** Installed skill directories protected on recognized shell writes. */
  skillWritePaths?: readonly string[];
  /** Trust paths used to detect deletion of a containing folder. */
  trustDeletePaths?: readonly string[];
}

/**
 * Tools that take a directory's CONTENT, so naming a folder that holds a
 * secret reads it: a search walks it, and a move hands every file in it
 * to a path that is no longer a state path. The code tools print the
 * matched text (a rewrite's dry run shows it in its diff) and the map
 * prints outlines, so they count too.
 * A listing (`os.fs.list`, `os.fs.glob`) shows names only.
 */
export const RECURSIVE_READ_TOOLS: ReadonlySet<string> = new Set([
  "os.fs.grep",
  "os.fs.move",
  "os.code.search",
  "os.code.rewrite",
  "os.fs.code_map",
]);

/**
 * Recursive readers whose omitted root is the working directory: with no
 * `path` they walk `ctx.workingDir`, which may be the state folder itself.
 * A move without a source moves nothing.
 */
const WORKING_DIR_WHEN_OMITTED: ReadonlySet<string> = new Set([
  "os.fs.grep",
  "os.code.search",
  "os.code.rewrite",
  "os.fs.code_map",
]);

interface CanonicalSecrets {
  /** Each secret file, lexically resolved and canonicalised. */
  files: string[];
  /**
   * The folders a secret lives in, up to and including the state
   * directory: naming one hands its content over to a recursive reader.
   * Folders above the state directory (home, `/`) are not listed: a
   * home-wide search is out of this check's reach and its business.
   */
  folders: string[];
  /** Directories whose whole content a shell command must not touch unasked. */
  directories: string[];
}

function canonicalSecrets(secrets: StateSecrets): CanonicalSecrets {
  const lexicalState = resolve(secrets.stateDir);
  const states = [lexicalState, canonical(lexicalState)];
  const files = new Set<string>();
  const folders = new Set<string>();
  const directories = new Set<string>();
  for (const file of secrets.files) {
    const lexical = resolve(file);
    const directory = isTrustDirectoryEntry(file);
    // Both spellings: a command names the path it was told, a symlinked
    // state directory (`/tmp` vs `/private/tmp`) resolves elsewhere.
    for (const spelling of [lexical, canonical(lexical)]) {
      if (directory) {
        directories.add(spelling);
        folders.add(spelling);
      } else {
        files.add(spelling);
      }
      const state = states.find((dir) => isInside(dir, spelling));
      if (state === undefined) continue;
      for (let dir = dirname(spelling); isInside(state, dir); dir = dirname(dir)) {
        folders.add(dir);
        if (dir === dirname(dir)) break;
      }
    }
  }
  return { files: [...files], folders: [...folders], directories: [...directories] };
}

/** Same absolute path; via `relative`, so case-insensitive on Windows as the filesystem is. */
function samePath(a: string, b: string): boolean {
  return a === b || (isInside(a, b) && isInside(b, a));
}

/** The secret `path` names, or `null`: a file exactly, or (when `folders`) a folder holding one. */
function secretNamedBy(
  path: string,
  known: CanonicalSecrets,
  folders: boolean,
): string | null {
  const real = canonical(path);
  for (const file of known.files) {
    if (samePath(file, path) || samePath(file, real)) return file;
  }
  if (
    folders &&
    known.folders.some((dir) => samePath(dir, path) || samePath(dir, real))
  ) {
    return path;
  }
  return null;
}

/** The protected directory `path` lies in, or `null`. */
function directoryHolding(path: string, known: CanonicalSecrets): string | null {
  const real = canonical(path);
  return (
    known.directories.find((dir) => isInside(dir, path) || isInside(dir, real)) ??
    null
  );
}

/**
 * The secret files a read-class call targets (the `READ_TOOL_TARGETS`
 * argument of `tool`), deduplicated; empty when it touches none. A
 * recursive reader (`RECURSIVE_READ_TOOLS`) also counts when its root is
 * a folder of the state that holds a secret; an omitted root is the
 * working directory (`WORKING_DIR_WHEN_OMITTED`).
 */
export function findStateSecretReads(
  tool: string,
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  secrets: StateSecrets,
): string[] {
  const targetsOf = READ_TOOL_TARGETS.get(tool);
  if (targetsOf === undefined) return [];
  const known = canonicalSecrets(secrets);
  const hits = new Set<string>();
  const named = targetsOf(args);
  const targets = named.length === 0 && WORKING_DIR_WHEN_OMITTED.has(tool) ? [ctx.workingDir] : named;
  for (const target of targets) {
    for (const path of readTargetPaths(target, ctx.workingDir)) {
      for (const envPath of [...processSecretPaths(path), ...processSecretPaths(canonical(path))]) hits.add(envPath);
      if (tool === "os.fs.grep" && isProcProcessDirectory(canonical(path))) hits.add(path);
      const hit = secretNamedBy(path, known, RECURSIVE_READ_TOOLS.has(tool)) ??
        secretDirectoryHolding(path, secrets.secretDirectories ?? []);
      if (hit !== null) hits.add(hit);
    }
  }
  return dedupe([...hits]);
}

const PROC_SECRETS = /(?:^|[^\w/.-])(\/proc\/[^/\s;"\u0060|<>&]+(?:\/task\/[^/\s;"\u0060|<>&]+)?\/([-\w.*?\[\]{}!,]+))(?=$|[^\w/.-])/g;

function processSecretPaths(text: string): string[] {
  return [...text.matchAll(PROC_SECRETS)]
    .filter(match => namesProcSecret(match[2]!))
    .map(match => match[1]!);
}

function namesProcSecret(name: string): boolean {
  return ["environ", "cmdline"].some(file => matchesName(name, file, "linux"));
}

/** Compile glob atoms plus nested brace lists, retaining empty alternatives. */
function matchesName(pattern: string, file: string, platform: NodeJS.Platform): boolean {
  const atom = (value: string) => globToRegExp(value, platform, true).source.slice(1, -1);
  function compile(value: string, depth: number): string {
    if (depth > 24) return atom(value);
    const open = value.indexOf("{");
    if (open < 0) return atom(value);
    const parts: string[] = [];
    let nested = 0;
    let start = open + 1;
    for (let index = start; index < value.length; index++) {
      const char = value[index];
      if (char === "{") nested++;
      if (char === "}") {
        if (nested === 0) {
          if (parts.length === 0) return atom(value.slice(0, index + 1)) + compile(value.slice(index + 1), depth + 1);
          parts.push(value.slice(start, index));
          return atom(value.slice(0, open)) + "(?:" + parts.map(part => compile(part, depth + 1)).join("|") +
            ")" + compile(value.slice(index + 1), depth + 1);
        }
        nested--;
      }
      if (char === "," && nested === 0) {
        parts.push(value.slice(start, index));
        start = index + 1;
      }
    }
    return atom(value);
  }
  try {
    return new RegExp("^" + compile(pattern, 0) + "$", platform === "win32" ? "i" : "").test(file);
  } catch {
    return false;
  }
}

function isProcProcessDirectory(path: string): boolean {
  return /^\/proc(?:\/(?:\d+|self|thread-self|[$*?][^/]*)(?:\/task(?:\/[^/]+)?)?)?$/.test(path);
}

/** Shell operators and grouping a path token ends at. */
const TOKEN_SPLIT = /[\s;|&<>()`{},]+/;
const GLOB = /[*?[]/;

/** `$HOME`, `${HOME}`, the state dir variable, and their Windows spellings, spelled out. */
function expandVariables(line: string, home: string, stateDir: string): string {
  return line
    .replace(/\$\{ATOMIC_AGENT_STATE_DIR\}|\$ATOMIC_AGENT_STATE_DIR\b/g, stateDir)
    .replace(/%ATOMIC_AGENT_STATE_DIR%|\$env:ATOMIC_AGENT_STATE_DIR\b/gi, stateDir)
    .replace(/\$\{HOME\}|\$HOME\b/g, home)
    .replace(/%USERPROFILE%|\$env:USERPROFILE\b|\$env:HOME\b/gi, home);
}

/** A glob token as a whole-path regular expression: `*` and `?` stay inside one segment. */
function globToRegExp(pattern: string, platform: NodeJS.Platform, includeHidden = false): RegExp {
  const sep = platform === "win32" ? "[\\\\/]" : "/";
  const notSep = platform === "win32" ? "[^\\\\/]" : "[^/]";
  let out = "";
  let segmentStart = true;
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i]!;
    const isSeparator = c === "/" || (platform === "win32" && c === "\\");
    if (!includeHidden && segmentStart && /[*?\[]/.test(c)) out += "(?!\\.)";
    segmentStart = isSeparator;
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        out += includeHidden ? ".*" : `(?:(?!${sep}\\.).)*`;
        i += 1;
      } else out += `${notSep}*`;
    } else if (c === "?") out += notSep;
    else if (c === "[") {
      const close = pattern.indexOf("]", i + 1);
      if (close === -1) out += "\\[";
      else {
        out += `[${pattern.slice(i + 1, close).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
        i = close;
      }
    } else if (isSeparator) out += sep;
    else out += c.replace(/[.+^${}()|\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`, platform === "win32" ? "i" : "");
}

/** Expand literal brace alternatives before compiling shell path patterns. */
function globAlternatives(pattern: string, budget = 4): string[] {
  const start = pattern.indexOf("{");
  const end = pattern.indexOf("}", start + 1);
  if (budget === 0 || start === -1 || end === -1) return [pattern];
  const choices = pattern.slice(start + 1, end).split(",");
  if (choices.length < 2 || choices.length > 16) return [pattern];
  return choices.flatMap((choice) =>
    globAlternatives(pattern.slice(0, start) + choice + pattern.slice(end + 1), budget - 1));
}

function globTouchesPath(pattern: string, root: string, platform: NodeJS.Platform, includeAncestors = false): boolean {
  try {
    const expression = globToRegExp(pattern, platform);
    for (let path = root; ; path = dirname(path)) {
      if (expression.test(path)) return true;
      if (!includeAncestors || dirname(path) === path) break;
    }
    for (let path = dirname(pattern); dirname(path) !== path; path = dirname(path)) {
      if (globToRegExp(path, platform).test(root)) return true;
    }
  } catch {
    // Malformed character classes have no usable match.
  }
  return false;
}

/** A recursive copy can merge into an existing child with the same name. */
function copyTouchesPath(source: string, destination: string, root: string, platform: NodeJS.Platform): boolean {
  if (!isInside(destination, root)) return false;
  const child = resolve(destination, relative(destination, root).split(sep)[0]!);
  if (child === destination || child === root) return false;
  try {
    if (!lstatSync(child).isDirectory()) return false;
    const leaf = basename(child);
    return globAlternatives(source).some((pattern) => {
      if (!globToRegExp(basename(pattern), platform).test(leaf)) return false;
      const parent = dirname(pattern);
      const directories = /[*?\[]/.test(parent) ? globSync(parent) : [parent];
      return directories.some((dir) => {
        try { return lstatSync(resolve(dir, leaf)).isDirectory(); }
        catch { return false; }
      });
    });
  } catch {
    return false;
  }
}

/** What a word of the command names on disk, or `null` when it names nothing. */
function pathOfToken(token: string, cwd: string, home: string): string | null {
  // `--env-file=…`, `FOO=…`, `curl -d @…`: the value is the path.
  let t = token;
  const eq = t.indexOf("=");
  if (eq >= 0) t = t.slice(eq + 1);
  t = t.replace(/^@/, "");
  if (t.length === 0 || isShellHttpUrl(t)) return null;
  const file = localFileOfUrl(t);
  if (file !== null) return file;
  if (t === "~") return home;
  if (t.startsWith("~/") || t.startsWith("~\\")) return resolve(home, t.slice(2));
  return isAbsolute(t) ? resolve(t) : resolve(cwd, t);
}

/** Recognize CLI invocations even with a wrapper in front of the binary. */
function managesHttpTokens(line: string, depth = 0): boolean {
  if (depth > 8) return false;
  // Resolve common shell lookups lexically. Never invoke a shell or resolve a binary here.
  const segments = splitCommandSegments(line.replace(
    /(?:\$\(\s*(?:command\s+-v|which|type\s+-P)\s+((?:atomic-agent|atag)(?:\.exe)?)\s*\)|`\s*(?:command\s+-v|which|type\s+-P)\s+((?:atomic-agent|atag)(?:\.exe)?)\s*`)/gi,
    (_, substitution, backticks) => substitution ?? backticks,
  ));
  const management = ([group, command]: readonly string[]) => group === "http" && command === "tokens";
  if (["atag", "atag.cmd", "atomic-agent", "atomic-agent.cmd"].some(program =>
    invocationsOf(segments, program).some(management))) return true;
  if (invocationsOf(segments, "node").some(args =>
    args.some((word, index) => /(?:^|[\\/])(?:src|dist)[\\/]cli[\\/]index\.(?:ts|js)$/.test(word)
      && management(args.slice(index + 1))))) return true;
  return NESTED_SHELL_PROGRAMS.some(program => invocationsOf(segments, program).some(args =>
    scanNestedShellOptions(args, program).scripts.some(script => managesHttpTokens(script, depth + 1))));
}

/**
 * The secret files (or secret-holding folders of the state) a shell
 * call names, deduplicated; empty when it names none. Best-effort, see
 * the module comment for what it does not see.
 */
export function findShellStateSecrets(
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  secrets: StateSecrets,
  env: ShellScopeEnv = { home: homedir(), platform: process.platform },
): string[] {
  const known = canonicalSecrets(secrets);
  let cwd = ctx.workingDir;
  if (typeof args.cwd === "string" && args.cwd.length > 0) {
    try {
      cwd = resolveUserPath(args.cwd, ctx.workingDir);
    } catch {
      cwd = ctx.workingDir;
    }
  }
  let line = expandVariables(shellCommandLine(args), env.home, secrets.stateDir);
  const segments = splitCommandSegments(line);
  // Quotes only group; on POSIX a backslash only escapes.
  line = line.replace(/["']/g, "");
  if (env.platform !== "win32") line = line.replace(/\\/g, "");

  const hits = new Set(processSecretPaths(line));
  if (managesHttpTokens(line)) {
    for (const file of known.files) {
      if (/(?:^|[\\/])http-tokens\.json$/i.test(file)) hits.add(file);
    }
  }
  const nameTokens = line.split(/[\s;|&<>()`]+/);
  for (const filename of ["serve-api.key", "http-tokens.json"]) {
    const literal = new RegExp(`(^|[^\\w.-])${filename.replace(".", "\\.")}(?=$|[^\\w.-])`, "i");
    if (literal.test(line) || nameTokens.some(token => {
      const name = token.split(/[\\/=]/).at(-1) ?? "";
      return name !== "*" && matchesName(name, filename, env.platform);
    })) {
      for (const file of known.files) {
        if (file.split(/[\\/]/).at(-1)?.toLowerCase() === filename) hits.add(file);
      }
    }
  }
  // Track simple directory changes and inspect paths after lifting shell substitutions.
  let procCwd = cwd;
  for (const [command, ...words] of segments) {
    if (command === undefined) continue;
    const program = programName(command);
    if ((program === "cd" || program === "pushd") && words.length === 1) {
      procCwd = pathOfToken(words[0]!, procCwd, env.home) ?? cwd;
      continue;
    }
    if (program === "popd") procCwd = cwd;
    const recursive = program === "find" || program === "rg" || (program === "grep" &&
      words.some(word => /^-[A-Za-z]*[rR][A-Za-z]*$/.test(word) || /^--(?:recursive|dereference-recursive)$/.test(word)));
    for (const token of words) {
      const path = pathOfToken(token, procCwd, env.home);
      if (path === null) continue;
      for (const resource of processSecretPaths(path)) hits.add(resource);
      if (recursive && isProcProcessDirectory(path)) hits.add(path);
    }
  }
  const processCommand = processSecretCommand(segments);
  if (processCommand) hits.add("process environment or arguments (" + processCommand + ")");
  // A secret spelled out in full anywhere on the line, glued to code
  // (`python3 -c open(/…/.env)`) or not.
  for (const file of [...known.files, ...known.directories]) {
    if (spelledOut(line, file)) hits.add(file);
  }
  const candidates = [...known.files, ...known.folders];
  for (const token of line.split(TOKEN_SPLIT)) {
    if (token.length === 0) continue;
    const path = pathOfToken(token, cwd, env.home);
    if (path === null) continue;
    for (const envPath of [...processSecretPaths(path), ...processSecretPaths(canonical(path))]) hits.add(envPath);
    if (GLOB.test(path)) {
      const pattern = globToRegExp(path, env.platform, true);
      for (const candidate of candidates) {
        if (pattern.test(candidate)) hits.add(candidate);
      }
      continue;
    }
    const hit = secretNamedBy(path, known, true) ?? directoryHolding(path, known);
    if (hit !== null) hits.add(hit);
  }
  return dedupe([...hits]);
}

/** Recognized writes to server key paths use the trust-config approval. */
export function shellServerKeyMutation(
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  secrets: StateSecrets,
  env?: ShellScopeEnv,
): boolean {
  const files = secrets.files.filter(path => /(?:^|[\\/])(?:(?:serve-api|llama-server)\.key|http-tokens\.json)$/i.test(path));
  if (files.length === 0) return false;
  const line = shellCommandLine(args);
  if (files.some(path => /(?:^|[\\/])http-tokens\.json$/i.test(path)) &&
      managesHttpTokens(line)) return true;
  return protectedWritePaths(args, ctx, files, env).length > 0;
}

function findTouchesPath(selection: FindSelection, protectedPath: string, platform: NodeJS.Platform): boolean {
  const { root, name, type, maxDepth = Infinity } = selection;
  if (isInside(protectedPath, root)) return true;
  if (!isInside(root, protectedPath)) return false;
  const depth = relative(root, protectedPath).split(sep).filter(Boolean).length;
  if (depth > maxDepth) return false;
  if (!name && !type) return true;
  let pattern: RegExp | undefined;
  try {
    pattern = name ? globToRegExp(name, platform, true) : undefined;
  } catch {
    return false;
  }
  const pending = [{ path: protectedPath, depth }];
  for (let inspected = 0; pending.length > 0; inspected += 1) {
    if (inspected >= 512) return true;
    const item = pending.pop()!;
    try {
      const stat = lstatSync(item.path);
      const kind = stat.isDirectory() ? "d" : stat.isFile() ? "f" : stat.isSymbolicLink() ? "l" : undefined;
      if ((!type || kind === type) && (!pattern || pattern.test(basename(item.path)))) return true;
      if (stat.isDirectory() && item.depth < maxDepth) {
        for (const child of readdirSync(item.path)) pending.push({ path: resolve(item.path, child), depth: item.depth + 1 });
      }
    } catch {
      // A missing entry cannot be emitted by this search.
    }
  }
  return false;
}

function protectedVariableParent(entries: readonly string[], home: string): NonNullable<WriteTargetScope["protectedVariableParent"]> {
  const roots = entries.flatMap((entry) => [resolve(entry), canonical(entry)]);
  const homePath = canonical(home);
  return (path, cwd) => {
    const candidate = canonical(path);
    const cwdPath = cwd === undefined ? undefined : canonical(cwd);
    return roots.some((root) => isInside(root, candidate) ||
      (!samePath(candidate, homePath) && (cwdPath === undefined || !samePath(candidate, cwdPath)) &&
        isInside(candidate, root)));
  };
}

function protectedWritePaths(
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  entries: readonly string[],
  env = { home: homedir(), platform: process.platform },
): string[] {
  if (entries.length === 0) return [];
  const scope: WriteTargetScope = { recursive: [], placed: [], home: env.home,
    protectedVariableParent: protectedVariableParent(entries, env.home) };
  const targets = scanWritePaths(args, ctx, scope);
  const writes = [...targets, ...scope.placed].flatMap((path) => [resolve(path), canonical(path)]);
  const recursive = scope.recursive.flatMap((path) => [resolve(path), canonical(path)]);
  const patterns = scope.patterns?.flatMap((pattern) => globAlternatives(pattern)) ?? [];
  const removalPatterns = scope.removalPatterns?.flatMap((pattern) => globAlternatives(pattern)) ?? [];
  const findSelections = scope.findSelections?.flatMap((selection) => {
    const root = canonical(selection.root);
    return root === selection.root ? [selection] : [selection, { ...selection, root }];
  }) ?? [];
  return entries.filter((entry) => {
    const path = resolve(entry);
    return [path, canonical(path)].some((root) =>
      writes.some((target) => samePath(root, target) ||
        (isTrustDirectoryEntry(entry) && isInside(root, target))) ||
      recursive.some((target) => isInside(target, root)) ||
      patterns.some((pattern) => globTouchesPath(pattern, root, env.platform)) ||
      removalPatterns.some((pattern) => globTouchesPath(pattern, root, env.platform, true)) ||
      scope.recursiveCopies?.some(({ source, destination }) => copyTouchesPath(source, destination, root, env.platform)) ||
      findSelections.some((selection) => findTouchesPath(selection, root, env.platform)));
  });
}

export function findShellSkillWrites(
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  secrets: StateSecrets,
  env?: ShellScopeEnv,
): string[] {
  return protectedWritePaths(args, ctx, secrets.skillWritePaths ?? [], env);
}

function scanWritePaths(
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  scope: WriteTargetScope,
): string[] {
  if (typeof args.cmd !== "string") return [];
  const argv = coerceShellArgs(args.args);
  if (!argv) return [];
  const cwd = typeof args.cwd === "string" && args.cwd ? resolveUserPath(args.cwd, ctx.workingDir) : ctx.workingDir;
  return needsShellInterpretation(args.cmd, argv)
    ? shellWriteTargets(shellCommandLine(args), cwd, scope)
    : execWriteTargets(args.cmd, expandShellGlobArgs(args.cmd, argv, cwd), cwd, scope);
}

export function findShellTrustDeletes(
  args: Record<string, unknown>,
  ctx: Pick<ToolContext, "workingDir">,
  secrets: StateSecrets,
  env: ShellScopeEnv = { home: homedir(), platform: process.platform },
): string[] {
  if (!secrets.trustDeletePaths?.length) return [];
  const removals: string[] = [];
  const scope: WriteTargetScope = {
    recursive: [], placed: [], home: env.home, removals,
    protectedVariableParent: protectedVariableParent(secrets.trustDeletePaths, env.home),
    skipRemovals: (cmd, rawArgs, cwd) => checkShellCommandGuard({ cmd, rawArgs, cwd }).action === "block",
  };
  scanWritePaths(args, ctx, scope);
  const patterns = scope.removalPatterns?.flatMap((pattern) => globAlternatives(pattern)) ?? [];
  const targets = removals.flatMap((path) => [resolve(path), canonical(path)]);
  return secrets.trustDeletePaths.filter((trusted) => {
    const path = resolve(trusted);
    return [path, canonical(path)].some((root) => targets.some((target) =>
      isInside(target, root) || (isTrustDirectoryEntry(trusted) && isInside(root, target))) ||
      patterns.some((pattern) => globTouchesPath(pattern, root, env.platform, true)));

  });
}

/** `file` appears in `line` as a whole path: not `.env` inside `.env.example`. */
function spelledOut(line: string, file: string): boolean {
  for (let at = line.indexOf(file); at !== -1; at = line.indexOf(file, at + 1)) {
    const next = line[at + file.length];
    if (next === undefined || !/[\w.-]/.test(next)) return true;
  }
  return false;
}

/** One entry per file: the lexical and canonical spellings of a path collapse. */
function dedupe(paths: string[]): string[] {
  const out: string[] = [];
  for (const path of paths) {
    const real = canonical(path);
    if (!out.some((seen) => samePath(canonical(seen), real))) out.push(path);
  }
  return out;
}

/** The prompt for a read of a secret file. */
export function stateSecretReadPrompt(paths: readonly string[]): string {
  return (
    `read ${paths.join(", ")} — the agent's own secret file (API keys, ` +
    `tokens, approval settings); asked every time, never granted for the session`
  );
}

/** The prompt for a shell command that names a secret file. */
export function stateSecretShellPrompt(
  commandLine: string,
  paths: readonly string[],
): string {
  return (
    `run \`${commandLine}\` — it names the agent's own secret files ` +
    `(API keys, tokens, approval settings, hooks, plugins): ${paths.join(", ")}; ` +
    `asked every time, never granted for the session`
  );
}

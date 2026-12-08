/** Redirect implicit shared caches without overriding project or external user caches. */
import { accessSync, constants, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const CACHE_PATHS: Readonly<Record<string, string>> = {
  npm_config_cache: "npm", npm_config_devdir: "node-gyp",
  npm_config_cache_dir: "pnpm-cache", YARN_GLOBAL_FOLDER: "yarn-berry",
  BUN_INSTALL_CACHE_DIR: "bun", PIP_CACHE_DIR: "pip", UV_CACHE_DIR: "uv", GOMODCACHE: "go-mod",
  GOCACHE: "go-build", CARGO_HOME: "cargo", GRADLE_USER_HOME: "gradle", XDG_CACHE_HOME: "xdg",
};
const EXPLICIT_CACHES = new Set(["GOMODCACHE", "CARGO_HOME", "GRADLE_USER_HOME"]);
const canonical = (path: string) => { try { return realpathSync(path); } catch { return resolve(path); } };
function externalCache(path: string | undefined, home: string): boolean {
  if (!path || !isAbsolute(path)) return false;
  const offset = relative(canonical(home), canonical(path));
  if (offset !== ".." && !offset.startsWith(`..${sep}`) && !isAbsolute(offset)) return false;
  try { accessSync(path, constants.R_OK); return true; } catch { return false; }
}

/** Preserving an environment value adds no mount or sandbox permission. */
export function withSandboxCacheEnv(env: NodeJS.ProcessEnv, root: string, home = homedir()): NodeJS.ProcessEnv {
  const inherited = (name: string) => Object.entries(env).find(([key]) => key.toUpperCase() === name.toUpperCase())?.[1];
  const replacements: NodeJS.ProcessEnv = {};
  for (const [name, subdir] of Object.entries(CACHE_PATHS)) {
    const value = inherited(name);
    replacements[name] = EXPLICIT_CACHES.has(name) && externalCache(value, home) ? value : join(root, subdir);
  }
  const mavenOpts = inherited("MAVEN_OPTS")?.trim();
  const explicitRepo = [...(mavenOpts?.matchAll(/(?:^|\s)-Dmaven\.repo\.local=([^\s"']+)(?=\s|$)/g) ?? [])].at(-1)?.[1];
  const repository = join(root, "m2");
  // POSIX mvn expands MAVEN_OPTS without eval: literal quotes cannot protect spaces.
  if (externalCache(explicitRepo, home) || /\s/.test(repository)) {
    if (mavenOpts !== undefined) replacements.MAVEN_OPTS = mavenOpts;
  } else {
    replacements.MAVEN_OPTS = `${mavenOpts ? mavenOpts + " " : ""}-Dmaven.repo.local=${repository}`;
  }
  const replaced = new Set(Object.keys(replacements).map(name => name.toUpperCase()));
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !replaced.has(name.toUpperCase())));
  return { ...kept, ...replacements };
}

/** Known package caches are redirected without granting access to shared homes. */
import { join } from "node:path";

const CACHE_PATHS: Readonly<Record<string, string>> = {
  npm_config_cache: "npm", npm_config_devdir: "node-gyp", npm_config_store_dir: "pnpm-store",
  npm_config_cache_dir: "pnpm-cache", YARN_CACHE_FOLDER: "yarn", YARN_GLOBAL_FOLDER: "yarn-berry",
  BUN_INSTALL_CACHE_DIR: "bun", PIP_CACHE_DIR: "pip", UV_CACHE_DIR: "uv", GOMODCACHE: "go-mod",
  GOCACHE: "go-build", CARGO_HOME: "cargo", GRADLE_USER_HOME: "gradle", XDG_CACHE_HOME: "xdg",
};

/** A fresh per-command root lives in the backend's writable temporary directory. */
export function withSandboxCacheEnv(env: NodeJS.ProcessEnv, root: string): NodeJS.ProcessEnv {
  const replacements: NodeJS.ProcessEnv = {};
  for (const [name, subdir] of Object.entries(CACHE_PATHS)) replacements[name] = join(root, subdir);
  const repository = join(root, "m2");
  const quoted = /\s/.test(repository) ? `"${repository}"` : repository;
  const mavenOpts = Object.entries(env).find(([name]) => name.toUpperCase() === "MAVEN_OPTS")?.[1]?.trim();
  replacements.MAVEN_OPTS = `${mavenOpts ? mavenOpts + " " : ""}-Dmaven.repo.local=${quoted}`;
  const replaced = new Set(Object.keys(replacements).map(name => name.toUpperCase()));
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !replaced.has(name.toUpperCase())));
  return { ...kept, ...replacements };
}

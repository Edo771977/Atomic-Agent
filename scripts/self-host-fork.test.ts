import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, root)), "utf8");

describe("self-host fork boundaries", () => {
  it("keeps the owner credential out of compose environment and dotenv", () => {
    const compose = read("compose.yaml");
    expect(compose).not.toContain("env_file:");
    expect(compose).not.toContain("ATOMIC_AGENT_API_KEY");
    expect(compose).toContain("127.0.0.1:8787:8787");
  });
  it("uses the existing protected key helper, then preserves CLI arguments with exec", () => {
    expect(existsSync(new URL("scripts/self-host-key.mjs", root))).toBe(true);
    expect(read("scripts/self-host-key.mjs")).toContain("resolveServeApiKey");
    expect(read("scripts/self-host-entrypoint.sh")).toContain('exec node /app/dist/cli/index.js "$@"');
    expect(read("Dockerfile")).toContain('"--api-key-file", "/data/serve-api.key"');
  });
  it("health checks only the runtime without a provider probe", () => {
    expect(read("Dockerfile")).toContain("/health?llama=0");
  });
  it("pins the base digest, apt snapshot and audited install-script policy", () => {
    const dockerfile = read("Dockerfile");
    expect(dockerfile).toMatch(/node:25\.7\.0-bookworm-slim@sha256:[a-f0-9]{64}/);
    expect(dockerfile).toContain("snapshot.debian.org");
    expect(dockerfile).toContain("npm ci --ignore-scripts");
    expect(dockerfile).not.toContain("npm@12");
  });
  it("denies build context by default, including local keys and state", () => {
    const ignore = read(".dockerignore");
    expect(ignore.trimStart()).toMatch(/^\*\*/);
    expect(ignore).toContain("**/serve-api.key");
    expect(ignore).toContain("**/http-tokens.json");
  });
  it("documents file credentials, loopback and the actual isolation limits", () => {
    const guide = read("docs/user/self-host.md");
    expect(guide).not.toContain('"8787:8787"');
    expect(guide).not.toContain("ATOMIC_AGENT_API_KEY=<");
    expect(guide).toContain("#235");
    expect(guide).toContain("#266");
  });
});

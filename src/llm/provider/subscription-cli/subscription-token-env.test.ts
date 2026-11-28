import { expect, it } from "vitest";
import { cliChildEnv } from "./cli-child-env.js";
import { buildApiKeyCommandEnv } from "../openai/api-key-command-env.js";

const base = { PATH: "fixture", CLAUDE_CODE_OAUTH_TOKEN: "claude-subscription-sentinel", OPENAI_API_KEY: "openai-sentinel", ANTHROPIC_API_KEY: "anthropic-sentinel", GH_TOKEN: "github-sentinel", ATOMIC_AGENT_API_KEY: "serve-sentinel", OTHER_TOKEN: "other-sentinel" };
it("restores only Claude subscription auth for the explicitly selected trusted Claude CLI", () => {
  const env = cliChildEnv([], base, "claude");
  expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe(base.CLAUDE_CODE_OAUTH_TOKEN);
  for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GH_TOKEN", "ATOMIC_AGENT_API_KEY", "OTHER_TOKEN"]) expect(env[key]).toBeUndefined();
  expect(base.OPENAI_API_KEY).toBe("openai-sentinel");
});
it("never gives Claude auth to Codex, an unspecified executable or a key helper", () => {
  for (const env of [cliChildEnv([], base, "codex"), cliChildEnv([], base), buildApiKeyCommandEnv(base)]) expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
});
it("keeps adapter exclusions stronger than subscription token restoration", () => {
  expect(cliChildEnv(["CLAUDE_CODE_OAUTH_TOKEN"], base, "claude").CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
});

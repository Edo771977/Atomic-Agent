import { expect, it } from "vitest";
import { stripUnknownKeySources } from "../../setup-share/known-provider-env.js";
import { cliChildEnv } from "../../llm/provider/subscription-cli/cli-child-env.js";

it("discards subscription executable paths and arguments, without retaining command bytes", () => {
  const entry: Record<string, unknown> = { id: "fixture", kind: "subscription-cli", subscriptionCli: { cli: "claude", binPath: "executable-sentinel", extraArgs: ["argument-sentinel"] } };
  const dropped = stripUnknownKeySources(entry);
  expect(entry.subscriptionCli).toEqual({ cli: "claude" });
  expect(dropped).toEqual(expect.arrayContaining(["subscriptionCli.binPath", "subscriptionCli.extraArgs"]));
  expect(JSON.stringify(entry)).not.toMatch(/sentinel/);
});

it.each([undefined, [], ["ANTHROPIC_BASE_URL"]])("filters vendor CLI credentials even with strip=%j", strip => {
  const env = cliChildEnv(strip, { PATH: "fixture-path", HOME: "fixture-home", OPENAI_API_KEY: "openai-sentinel", GH_TOKEN: "gh-sentinel", ATOMIC_AGENT_API_KEY: "serve-sentinel", ATOMIC_AGENT_OTHER: "metadata-sentinel", PG_PASSWORD: "pg-sentinel", DISCORD_BOT_TOKEN: "discord-sentinel" });
  expect(Object.values(env).some(value => value?.includes("sentinel"))).toBe(false);
  expect(env).toMatchObject({ PATH: "fixture-path", HOME: "fixture-home", ATOMIC_AGENT_TOOL_CHILD: "1" });
});

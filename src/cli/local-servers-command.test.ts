import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as configFile from "../config/config-file.js";
import { USER_CONFIG_DEFAULTS } from "../config/config-schema.js";
import { makeProviderPolicy, runWithProviderPolicy } from "../llm/provider-policy.js";
import { detectLocalServers } from "../llm/provider/presets/detect-local-servers.js";
import * as organization from "../policy/policy-active.js";
import { EMPTY_POLICY } from "../policy/policy-evaluator.js";
import { localServersCommand } from "./local-servers-command.js";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("refuses a tool child before requesting discovery even with otherwise valid arguments", async () => {
  vi.stubEnv("ATOMIC_AGENT_TOOL_CHILD", "1");
  const detect = vi.fn(async () => []);
  const write = vi.fn();
  const writeErr = vi.fn();
  expect(await localServersCommand(["--json"], { detect, write, writeErr })).toBe(77);
  expect(detect).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it.each([["--help", 0], ["--save", 2], ["http://fixture.invalid/", 2]] as const)(
  "does not inspect anything for the %s request", async (arg, status) => {
    const verifyOperator = vi.fn();
    const detect = vi.fn();
    expect(await localServersCommand([arg], { detect, verifyOperator, write: vi.fn(), writeErr: vi.fn() })).toBe(status);
    expect(verifyOperator).not.toHaveBeenCalled();
    expect(detect).not.toHaveBeenCalled();
  },
);

function commandFixture() {
  const write = vi.fn();
  const writeErr = vi.fn();
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [{ id: "fixture/model" }] }));
  const deps = {
    verifyOperator: () => true,
    detect: (options: Parameters<typeof detectLocalServers>[0]) => detectLocalServers({ ...options, fetch: request }),
    write, writeErr,
  };
  return { request, deps, write, writeErr };
}

it("registers the command at the ordinary CLI entry and produces a text or JSON report only", async () => {
  const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  expect(source).toMatch(/name: "local-servers",[\s\S]*?localServersCommand\(args\)/);
  vi.spyOn(configFile, "readUserConfigFileSync").mockReturnValue(null);
  vi.spyOn(organization, "activePolicy").mockReturnValue(EMPTY_POLICY);
  vi.stubEnv("ATOMIC_AGENT_OFFLINE", "1");
  const f = commandFixture();
  expect(await localServersCommand(["--json"], f.deps)).toBe(0);
  expect(f.request).toHaveBeenCalledTimes(3);
  expect(JSON.parse(String(f.write.mock.calls[0]?.[0]))).toEqual({ servers: [
    { kind: "llama-app", label: "Llama app (llama.cpp)", baseUrl: "http://127.0.0.1:9931", models: ["fixture/model"] },
    { kind: "lmstudio", label: "LM Studio", baseUrl: "http://127.0.0.1:1234", models: ["fixture/model"] },
  ] });
  expect(f.writeErr).not.toHaveBeenCalled();
  expect(await localServersCommand([], f.deps)).toBe(0);
  expect(f.write).toHaveBeenLastCalledWith(expect.stringContaining("Unverified loopback endpoint reports"));
});

it.each(["deny", "ask"] as const)("applies project and organization %s policy before transport", async effect => {
  const config = structuredClone(USER_CONFIG_DEFAULTS);
  config.projects.constraints = {
    [process.cwd()]: { allowedProviders: ["local-llama", "lmstudio"], allowedEgress: ["web"] },
  };
  vi.spyOn(configFile, "readUserConfigFileSync").mockReturnValue(config);
  vi.spyOn(organization, "activePolicy").mockReturnValue({
    ...EMPTY_POLICY, rules: [{ action: "webfetch", resource: "http://127.0.0.1:9931/*", effect, source: "system", index: 0 }],
  });
  const f = commandFixture();
  const inherited = makeProviderPolicy({
    key: "fixture", matchedDir: process.cwd(), allowedProviders: ["local-llama", "lmstudio", "ollama"], allowedEgress: ["web"],
  });
  expect(await runWithProviderPolicy(inherited, () => localServersCommand(["--json"], f.deps))).toBe(0);
  expect(f.request.mock.calls.map(([url]) => url)).toEqual(["http://127.0.0.1:1234/v1/models"]);
});

it("fails closed when a local organization policy cannot be verified without a network fetch", async () => {
  vi.spyOn(configFile, "readUserConfigFileSync").mockReturnValue(null);
  vi.spyOn(organization, "activePolicy").mockReturnValue({
    ...EMPTY_POLICY, sources: [{ kind: "url", state: "unreachable", location: "https://fixture.invalid/policy" }],
  });
  const f = commandFixture();
  expect(await localServersCommand([], f.deps)).toBe(1);
  expect(f.request).not.toHaveBeenCalled();
  expect(f.writeErr).toHaveBeenCalledExactlyOnceWith("Cannot verify policy for local server discovery.\n");
});

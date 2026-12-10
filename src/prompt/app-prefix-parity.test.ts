import { expect, it } from "vitest";
import { buildGrammar, buildGrammarForTools, grammarToolNames } from "../llm/grammar/build-grammar.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "./tool-descriptors.js";
import { filterToolDescriptorsByConfig, type ToolGateConfig } from "../runtime/filter-disabled-tools.js";
import { buildStablePrefix } from "./stable-prefix.js";
import { createHash } from "node:crypto";
import { APP_TOOL_DESCRIPTORS } from "../tools/app/app-tool-contract.js";
const gates: ToolGateConfig = { browser: { enabled: true }, web: { search: { enabled: true } }, vision: { enabled: false, providerAvailable: false }, memory: { profile: { enabled: false }, notes: { enabled: false }, lessons: { enabled: false }, procedures: { enabled: false } }, tasks: { agentToolsEnabled: false }, email: { available: false }, mcp: { enabled: false }, github: { connected: false }, fusion: { enabled: false }, image: { available: false }, video: { available: false }, screen: { enabled: false } };
const prefix = (toolDescriptors: typeof DEFAULT_TOOL_DESCRIPTORS) => buildStablePrefix({ toolDescriptors, skillCatalog: [], capabilities: { platform: "linux", arch: "x64", workingDir: "/inert", browserChannel: "none", hasClipboard: false, hasWmctrl: false, hasNotifications: false } });
it("keeps default/off catalog, grammar and stable prefix byte-identical to the catalog without apps", async () => {
  const legacy = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS.filter(d => !d.name.startsWith("app.")), gates);
  const implicit = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, gates), explicit = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, { ...gates, apps: { enabled: false } });
  expect(implicit).toEqual(legacy); expect(explicit).toEqual(legacy); expect(prefix(implicit)).toBe(prefix(legacy)); expect(prefix(explicit)).toBe(prefix(legacy));
  expect(await buildGrammar(PLAIN_INSTRUCT_PROFILE, undefined, { appsEnabled: false })).toBe(await buildGrammar(PLAIN_INSTRUCT_PROFILE));
  expect(await buildGrammar(PLAIN_INSTRUCT_PROFILE)).not.toContain("app.create");
});
it("intentionally teaches all five closed app schemas only when enabled", async () => {
  const enabled = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, { ...gates, apps: { enabled: true } });
  const grammar = await buildGrammar(PLAIN_INSTRUCT_PROFILE, undefined, { appsEnabled: true }); expect(grammar).toContain("app.create");
  const names = grammarToolNames(buildGrammarForTools(grammar, enabled.map(d => d.name))); expect(names).not.toBeNull();
  for (const d of APP_TOOL_DESCRIPTORS) { expect(enabled.some(t => t.name === d.name)).toBe(true); expect(names).toContain(d.name); expect(prefix(enabled)).toContain(d.name); expect(d.argsJsonSchema).toMatchObject({ additionalProperties: false }); }
});
it("pins the intentional app descriptor/schema bytes without changing shell or LSP parity", () => {
  expect(createHash("sha256").update(JSON.stringify(APP_TOOL_DESCRIPTORS)).digest("hex")).toBe("bb7b6701f66caf2938b00ea07f6c37b9e1a5dde7d9427b761a677dc517be72a1");
});

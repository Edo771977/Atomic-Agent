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
it("keeps the legacy first descriptor and app tools in their explicit tail order", () => {
  expect(DEFAULT_TOOL_DESCRIPTORS[0]?.name).toBe("browser.navigate");
  expect(DEFAULT_TOOL_DESCRIPTORS.slice(-5).map(d => d.name)).toEqual(["app.list", "app.read", "app.create", "app.update", "app.delete"]);
});
it("pins main's app-off model bytes", async () => {
  const descriptors = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, { ...gates, apps: { enabled: false } });
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  expect(hash(JSON.stringify(descriptors))).toBe("28140b49a09accba2260b6640b9dea3e22840e963c90745e7608cc6ca5bb78a4");
  expect(hash(prefix(descriptors))).toBe("ae16f570a1c1e7662e236412322f92388b82d721079014aea7b884f2df919760");
  expect(hash(buildGrammarForTools(await buildGrammar(PLAIN_INSTRUCT_PROFILE), descriptors.map(d => d.name)))).toBe("4986270ca3580ed9e82a5b51d297b816cab5a7585524c392d870292debcbaad6");
});
it("pins the intentional app-on catalog order and stable-prefix bytes", async () => {
  const descriptors = filterToolDescriptorsByConfig(DEFAULT_TOOL_DESCRIPTORS, { ...gates, apps: { enabled: true } });
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  expect(hash(JSON.stringify(descriptors))).toBe("d6471bb20677612d143c3d5623e2c3d35c9281d5ed0ab685e290fa5829cb4e53");
  expect(hash(prefix(descriptors))).toBe("58a37bccba4717c5ca65ca9f205616c0e0b8823cc879475ff98b124100f8f253");
  expect(hash(buildGrammarForTools(await buildGrammar(PLAIN_INSTRUCT_PROFILE, undefined, { appsEnabled: true }), descriptors.map(d => d.name)))).toBe("acf6aadcf793cc44c113bd538cda925161b3d18e6b771f8881a18194426cd777");
});

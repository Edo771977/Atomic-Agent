import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { getConfig, resetConfigCache, USER_CONFIG_DEFAULTS, parseUserConfigFile, getUserConfigPath, writeUserConfigFileSync } from "./index.js";
import { upsertLlmProvider } from "./llm-provider-commands.js";
import { setModelModeInConfig } from "./model-mode-commands.js";
import { applyFusionSetupInConfig } from "./fusion-setup-commands.js";
import { captureModelModePolicy, resolveModelMode } from "../llm/model-mode.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import { saveProviderWizardToConfig } from "../tui/providers/save-provider-wizard.js";
import { createProvidersWizardState } from "../tui/providers/providers-wizard-state.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "provider-mode-defaults-")); process.env.ATOMIC_AGENT_STATE_DIR = root; resetConfigCache();
  writeUserConfigFileSync(getUserConfigPath(root), { ...USER_CONFIG_DEFAULTS }); resetConfigCache();
});
afterEach(() => { resetConfigCache(); delete process.env.ATOMIC_AGENT_STATE_DIR; rmSync(root, { recursive: true, force: true }); });
const raw = () => JSON.parse(readFileSync(getUserConfigPath(root), "utf8")) as { llm: { providers: Array<{ id: string; modelMode?: string }> } };

it.each(["llama-server", "openai-compatible", "openrouter"])("upsert omits only local defaults and retains main text mode for %s", kind => {
  const entry = upsertLlmProvider({ id: "added", kind, baseUrl: "https://llm.example.com", url: "http://192.0.2.2:9000" });
  if (kind === "openrouter") {
    expect(entry.modelMode).toBe("cloud"); expect(raw().llm.providers.find(p => p.id === "added")!.modelMode).toBe("cloud");
  } else { expect(entry).not.toHaveProperty("modelMode"); expect(raw().llm.providers.find(p => p.id === "added")).not.toHaveProperty("modelMode"); }
  expect(resolveModelMode(captureModelModePolicy(resolveLlmConfig(getConfig())), "added").mode).toBe(kind === "openrouter" ? "cloud" : "local");
  setModelModeInConfig({ providerId: "added", mode: "local" });
  expect(resolveModelMode(captureModelModePolicy(resolveLlmConfig(getConfig())), "added")).toMatchObject({ mode: "local", source: "provider" });
});

it("the wizard does not persist a local default for a public compatible gateway", () => {
  const built = saveProviderWizardToConfig({ ...createProvidersWizardState("add"), kind: "openai-compatible", phase: "chat_model_line", apiKeyBuffer: "fixture-key", baseUrlLine: "http://192.0.2.2:9000", chatModelLine: "vision" });
  expect(built.entry).not.toHaveProperty("modelMode");
  expect(raw().llm.providers.find(p => p.id === built.entry.id)).not.toHaveProperty("modelMode");
});

it("fusion setup leaves a new provider default implicit", () => {
  applyFusionSetupInConfig({ addProvider: { id: "added", kind: "openai-compatible", baseUrl: "https://llm.example.com" }, activeTextProvider: "added", fusion: { orchestratorProvider: "added", workerProvider: "local-llama" } });
  expect(raw().llm.providers.find(p => p.id === "added")).not.toHaveProperty("modelMode");
});

it("migrates saved duplicate defaults once but preserves fresh explicit choices and text modes", () => {
  const providers = [{ id: "remote", kind: "openai-compatible", baseUrl: "https://llm.example.com", modelMode: "local" }, { id: "cloud", kind: "openrouter", modelMode: "cloud" }, { id: "manual", kind: "openrouter", modelMode: "local" }];
  const migrated = parseUserConfigFile({ version: 80, llm: { activeTextProvider: "remote", providers } });
  expect(migrated.llm!.providers[0]).not.toHaveProperty("modelMode"); expect(migrated.llm!.providers[1]!.modelMode).toBe("cloud");
  expect(migrated.llm!.providers[2]!.modelMode).toBe("local");
  const mode = captureModelModePolicy({ ...resolveLlmConfig(getConfig()), providers: migrated.llm!.providers });
  expect(resolveModelMode(mode, "remote")).toMatchObject({ mode: "local", source: "legacy" });
  expect(resolveModelMode(mode, "cloud").mode).toBe("cloud");
  const explicit = parseUserConfigFile({ ...migrated, llm: { ...migrated.llm!, providers } });
  expect(explicit.llm!.providers[0]!.modelMode).toBe("local");
  // An approved raw write can lower the document version; no state watermark
  // distinguishes this from a genuinely old file, so migration runs again.
  expect(parseUserConfigFile({ ...explicit, version: 80 }).llm!.providers[0]).not.toHaveProperty("modelMode");
});

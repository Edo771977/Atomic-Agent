import { createHash } from "node:crypto";
import type { AtomicAgentConfig } from "../config/index.js";
import type { ProviderRegistry } from "../llm/provider/registry/provider-registry.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import { resolveRunMode } from "../llm/run-mode/resolve-run-mode.js";
import { resolveTurnRoute } from "../session/session-route.js";

interface RouteInputs {
  config: AtomicAgentConfig;
  registry: Pick<ProviderRegistry, "activeTextProviderId" | "getProvider" | "getLoadedEntrySnapshot">;
  candidates: readonly string[];
  favorite?: { readonly provider: string; readonly model: string };
  standing: string | null;
  policy?: unknown;
}

function readRoute({ config, registry, candidates, standing, policy, favorite }: RouteInputs) {
  const resolved = resolveLlmConfig(config);
  const managedModelId = config.localModels.managed.modelId;
  const mode = resolveRunMode(resolved, { managedModelId });
  if (mode.stored === "fusion" || mode.effective === "fusion" ||
      (config.llm?.router?.enabled && config.llm.router.rules?.length)) {
    throw new Error("Individual command review is unavailable with Fusion or request-dependent routing.");
  }
  if (registry.activeTextProviderId !== resolved.activeTextProvider) throw new Error("Model routing is changing. Preview the command again.");
  const route = resolveTurnRoute({ resolved, runMode: mode, managedModelId, fallbackOverrideId: standing });
  if (!favorite && !candidates.length) throw new Error("No eligible recipient for this command.");
  // The text completion seam sends a per-turn pin directly to one link (unary and stream).
  const ids = favorite ? [favorite.provider] : [...new Set([route.main.providerId, ...candidates])];
  const handles = ids.map(id => registry.getProvider(id));
  const links = ids.map((id, i) => {
    const handle = handles[i];
    const loaded = registry.getLoadedEntrySnapshot(id);
    const entry = resolved.providers.find(provider => provider.id === id);
    if (!entry || !handle || !loaded) throw new Error("A configured command recipient is unavailable.");
    const routeModel = resolveTurnRoute({ resolved, runMode: mode, managedModelId, pinnedProviderId: id }).main.model;
    const model = favorite?.model ?? handle.chatModelId ?? routeModel;
    return { id, model, routeModel, loaded, textUrl: handle.textRequestBaseUrl,
      configuredBase: entry.baseUrl, configuredUrl: entry.url };
  });
  const descriptions = links.map(link => {
    const endpoint = link.textUrl ?? link.loaded.baseUrl ?? link.loaded.url;
    const target = endpoint ? " [" + createHash("sha256").update(endpoint).digest("hex").slice(0, 12) + "]" : "";
    return link.id + (link.model ? " / " + link.model : "") + target;
  });
  const label = `${mode.effective}: ${descriptions.join(" → ")}`;
  // Only provider/model labels leave this helper. Endpoint paths and registry identities are comparison inputs.
  const key = createHash("sha256").update(JSON.stringify([mode.stored, mode.effective, route.main, candidates, standing, policy, links])).digest("hex");
  return { label, handles, key };
}

/** A local review of the normal TUI text route, including other eligible fallback links. */
export function captureOwnCommandRoute(readInputs: () => RouteInputs) {
  const original = readRoute(readInputs());
  return {
    label: original.label,
    recheck(): void {
      const current = readRoute(readInputs());
      if (current.key !== original.key || current.handles.some((provider, i) => provider !== original.handles[i])) {
        throw new Error("Model route changed. Preview the command again.");
      }
    },
  };
}

import { offlineRefusalFor } from "../../offline-network.js";
import { assertProviderAllowed, currentProviderPolicy, ProviderNotAllowedError } from "../../provider-policy.js";
import { isPrivacyShieldEnabledForRequest } from "../../../privacy/index.js";
import { isLocalServerUrl } from "../openai/local-server-url.js";

const CLOUD_HOST = "ollama.com";

/** Model names advertised for the local API, including gpt-oss:120b-cloud.
 * The daemon address remains the transport and credential destination. */
export function isOllamaCloudRelay(id: string, url: string, model?: string): boolean {
  if (!model || !/(?:[:-]cloud)$/i.test(model.trim())) return false;
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") return false;
    if (endpoint.hostname === CLOUD_HOST || endpoint.hostname.endsWith(".ollama.com")) return false;
    return id === "ollama" || (endpoint.port === "11434" && isLocalServerUrl(url));
  } catch {
    return false;
  }
}

/** Additional admission for the cloud hop behind the configured daemon. */
export function assertOllamaCloudAdmission(input: {
  providerId: string;
  daemonUrl: string;
  localOnly: boolean;
  media?: "image" | "audio";
  shield?: "on" | "off" | "auto" | undefined;
  sessionId?: string | undefined;
}): void {
  const offline = offlineRefusalFor(CLOUD_HOST, "Ollama Cloud inference");
  if (offline) throw offline;
  assertProviderAllowed(input.providerId, { constraintsActive: () => false, endpoint: () => ({ local: true, url: input.daemonUrl }) });
  const policy = currentProviderPolicy();
  if (policy && !policy.allowedProviderHosts.includes(CLOUD_HOST)) {
    throw new ProviderNotAllowedError({ reason: "remote-endpoint", providerId: input.providerId, policy, endpointHost: CLOUD_HOST });
  }
  if (input.media && (input.shield === "on" || (input.shield !== "off" && isPrivacyShieldEnabledForRequest(input.sessionId)))) {
    throw new Error(`Privacy Shield refuses remote ${input.media} bytes on Ollama Cloud`);
  }
  if (input.localOnly) throw new Error("A local-only request cannot use an Ollama Cloud model");
}

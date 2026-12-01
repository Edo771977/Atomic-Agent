/** Whether the base URL is Ollama's hosted API (the `ollama-cloud` preset). */
export function isOllamaCloudHost(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "ollama.com" || host.endsWith(".ollama.com");
  } catch {
    return false;
  }
}

/** A daemon identified by its preset ID or its conventional API port.
 * The hosted Ollama service is accessed directly, without a daemon hop. */
export function isOllamaDaemon(id: string | undefined, url: string | undefined): boolean {
  if (!url || isOllamaCloudHost(url)) return false;
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") return false;
    return id === "ollama" || endpoint.port === "11434";
  } catch {
    return false;
  }
}

/** Cloud model tags offered by the daemon API, including gpt-oss:120b-cloud. */
export function isOllamaCloudModel(model: string | undefined): boolean {
  return typeof model === "string" && /[:-]cloud$/i.test(model.trim());
}

export function isOllamaCloudRelay(id: string | undefined, url: string | undefined, model?: string): boolean {
  return isOllamaCloudModel(model) && isOllamaDaemon(id, url);
}

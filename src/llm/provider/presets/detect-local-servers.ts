/** Operator-requested metadata from three fixed IPv4 loopback endpoints (ATO-2013, ATO-2168). */

/** Which kind of server answered. */
export type LocalServerKind = "ollama" | "lmstudio" | "llama-app";

export interface DetectedLocalServer {
  readonly kind: LocalServerKind;
  /** What the setup screens call it. */
  readonly label: string;
  /** The address that answered, without a trailing `/v1`. */
  readonly baseUrl: string;
  /** Unverified model ids reported by the endpoint, not routing identities. */
  readonly models: readonly string[];
}

interface LocalServerTarget {
  readonly kind: LocalServerKind;
  readonly label: string;
  readonly baseUrl: string;
  readonly providerId: string;
  readonly modelsPath: string;
}

const LOCAL_SERVER_TARGETS: readonly LocalServerTarget[] = [
  {
    kind: "llama-app",
    label: "Llama app (llama.cpp)",
    baseUrl: "http://127.0.0.1:9931",
    providerId: "local-llama",
    modelsPath: "/v1/models",
  },
  {
    kind: "ollama",
    label: "Ollama",
    baseUrl: "http://127.0.0.1:11434",
    providerId: "ollama",
    modelsPath: "/api/tags",
  },
  {
    kind: "lmstudio",
    label: "LM Studio",
    baseUrl: "http://127.0.0.1:1234",
    providerId: "lmstudio",
    modelsPath: "/v1/models",
  },
];

const DETECT_TIMEOUT_MS = 800;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MODELS = 100;
const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]{0,127}$/;

export interface DetectLocalServersOptions {
  readonly admit: (providerId: string, url: string) => boolean;
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}

function stringIds(list: unknown[], field: "id" | "name" | "model"): string[] {
  const values = new Set<string>();
  for (const item of list) {
    if (item === null || typeof item !== "object") continue;
    const value = (item as Record<string, unknown>)[field];
    if (typeof value !== "string" || !MODEL_ID.test(value)) continue;
    values.add(value);
    if (values.size >= MAX_MODELS) break;
  }
  return [...values];
}

/**
 * Model ids from a model-list body, or `null` when the body is not the
 * shape this server kind answers with. A wrong shape means some other
 * program holds the port, and it must not be offered as a model server.
 */
export function readModelIds(kind: LocalServerKind, body: unknown): string[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  if (kind === "ollama") {
    // GET /api/tags: { models: [{ name, model, ... }] }
    if (!Array.isArray(record.models)) return null;
    const names = stringIds(record.models, "name");
    return names.length > 0 ? names : stringIds(record.models, "model");
  }
  // OpenAI shape: { object: "list", data: [{ id }] } (LM Studio, llama-server).
  if (!Array.isArray(record.data)) return null;
  return stringIds(record.data, "id");
}

async function getJson(fetchImpl: typeof fetch, url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: "GET", headers: { accept: "application/json" }, signal,
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
  });
  const length = response.headers.get("content-length");
  if (response.status !== 200 || response.redirected || (response.url !== "" && response.url !== url)
    || (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES))) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) return null;
  const buffer = Buffer.alloc(MAX_BODY_BYTES);
  let lengthRead = 0;
  let finished = false;
  try {
    for (;;) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) { finished = true; break; }
      if (chunk.value.byteLength > MAX_BODY_BYTES - lengthRead) return null;
      buffer.set(chunk.value, lengthRead);
      lengthRead += chunk.value.byteLength;
    }
    signal.throwIfAborted();
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, lengthRead))) as unknown;
  } finally {
    if (!finished) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function probeTarget(
  target: LocalServerTarget,
  options: DetectLocalServersOptions,
  signal: AbortSignal,
): Promise<DetectedLocalServer | null> {
  const { kind, label, baseUrl } = target;
  const url = `${baseUrl}${target.modelsPath}`;
  try {
    signal.throwIfAborted();
    const body = await getJson(options.fetch ?? fetch, url, signal);
    const models = readModelIds(kind, body);
    return models === null ? null : { kind, label, baseUrl, models };
  } catch {
    // Refused, timed out or malformed. There is no second request.
    return null;
  }
}

/** Return only responses in the fixed target order. An operator abort discards the result. */
export async function detectLocalServers(options: DetectLocalServersOptions): Promise<DetectedLocalServer[]> {
  options.signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(DETECT_TIMEOUT_MS);
  const signal = options.signal === undefined ? timeout : AbortSignal.any([options.signal, timeout]);
  // Finish all policy decisions before dispatch so an unreadable policy
  // cannot leave an already-running subset of the probes behind.
  const allowed = LOCAL_SERVER_TARGETS.filter(target => options.admit(target.providerId, `${target.baseUrl}${target.modelsPath}`));
  const result = await Promise.all(allowed.map(target => probeTarget(target, options, signal)));
  options.signal?.throwIfAborted();
  return result.filter(row => row !== null);
}

export function describeDetectedServer(server: DetectedLocalServer): string {
  const n = server.models.length;
  return `${server.label} (${n === 1 ? "1 reported model" : `${n} reported models`})`;
}

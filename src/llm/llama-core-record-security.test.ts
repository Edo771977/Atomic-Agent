import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../local-llm/server/engine-pid-identity.js", async () => ({
  ...await vi.importActual<typeof import("../local-llm/server/engine-pid-identity.js")>("../local-llm/server/engine-pid-identity.js"),
  findRegisteredEnginePortHolder: vi.fn(),
  readEngineIdentity: vi.fn(),
}));

import { getUserConfigPath, writeUserConfigFileSync } from "../config/config-file.js";
import { USER_CONFIG_DEFAULTS } from "../config/config-schema.js";
import { getConfig, resetConfigCache } from "../config/index.js";
import { coreSessionPath, type CoreSessionRecord } from "../local-llm/core/core-state.js";
import * as coreState from "../local-llm/core/core-state.js";
import { refreshCoreKeyForUrl } from "../local-llm/core/core-sessions.js";
import { findRegisteredEnginePortHolder, readEngineIdentity } from "../local-llm/server/engine-pid-identity.js";
import { LlamaServerClient, LlamaServerError } from "./llama-server-client.js";

let stateDir: string;
let dataDir: string;
let record: CoreSessionRecord;
const URL = "http://127.0.0.1:19091";

function save() {
  const path = coreSessionPath(dataDir, "chat"); mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(record));
}
function foreign() { vi.mocked(findRegisteredEnginePortHolder).mockResolvedValue({ pid: 42001, executable: "foreign", atagDataDir: null }); }

beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), "core-record-security-"));
  process.env.ATOMIC_AGENT_STATE_DIR = stateDir;
  writeUserConfigFileSync(getUserConfigPath(stateDir), {
    ...USER_CONFIG_DEFAULTS,
    localModels: { ...USER_CONFIG_DEFAULTS.localModels, mode: "managed", url: URL,
      managed: { ...USER_CONFIG_DEFAULTS.localModels.managed, port: 19091, engine: "atomic-core" } },
  });
  resetConfigCache(); dataDir = getConfig().paths.localModelsDataDir;
  record = { coreVersion: "0.18.6", instanceId: "fixture", pid: 42000, port: 19091, model_id: "m", model_path: "m.gguf",
    api_key: "old-secret", provider: "llamacpp", is_embedding: false, generation: "g1", pidStartTimeMs: 1700000000000 };
  save();
  vi.mocked(findRegisteredEnginePortHolder).mockResolvedValue({ pid: record.pid, executable: join(dataDir, "core/versions/v/data/llama-server"), atagDataDir: dataDir, coreManaged: true });
  vi.mocked(readEngineIdentity).mockResolvedValue({ pidStartTimeMs: record.pidStartTimeMs, pidExecutable: join(dataDir, "core/versions/v/data/llama-server") });
});
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); delete process.env.ATOMIC_AGENT_STATE_DIR; resetConfigCache(); rmSync(stateDir, { recursive: true, force: true }); });

describe("Core records never authorize a foreign listener", () => {
  it.each(["managed", "external"] as const)("keeps Core key provenance if its custom-port record disappears in %s mode", async mode => {
    writeUserConfigFileSync(getUserConfigPath(stateDir), { ...USER_CONFIG_DEFAULTS, localModels: { ...USER_CONFIG_DEFAULTS.localModels, mode } });
    resetConfigCache(); foreign();
    // Eligibility checks may read first. Rotate specifically after header selection.
    let selected = false;
    vi.spyOn(coreState, "coreKeyForUrl").mockImplementation(() => {
      if (!selected && new Error().stack?.includes("buildHeaders")) { selected = true; return "core-secret"; }
      return null;
    });
    const request = vi.fn<typeof fetch>(async () => new Response("", { status: 401 }));
    const refresh = vi.fn(async () => null);
    const client = new LlamaServerClient({ baseUrl: "http://127.0.0.1:19999", apiKey: "operator-key", ownEngineState: () => "unknown", refreshApiKey: refresh, fetchImpl: request, progressWatch: false });
    await expect(client.complete({ prompt: "p" })).rejects.toMatchObject({ status: 401 });
    expect(selected).toBe(true);
    expect(new Headers(request.mock.calls[0]![1]?.headers).has("authorization")).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("keeps independent custom-port credentials outside managed mode's owned ports", async () => {
    vi.spyOn(coreState, "coreKeyForUrl").mockReturnValue(null); foreign();
    const request = vi.fn<typeof fetch>(async () => Response.json({ content: "ok" }));
    const client = new LlamaServerClient({ baseUrl: "http://127.0.0.1:19999", apiKey: "operator-key", ownEngineState: () => "unknown", fetchImpl: request, progressWatch: false });
    await client.complete({ prompt: "p" });
    expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer operator-key");
    expect(readEngineIdentity).not.toHaveBeenCalled();
  });
  it.each(["127.0.0.1", "localhost", "[::1]"])("sends the configured key to a verified managed listener at %s", async host => {
    const request = vi.fn<typeof fetch>(async () => Response.json({ content: "ok" }));
    const client = new LlamaServerClient({ baseUrl: `http://${host}:19091`, apiKey: "old-secret", ownEngineState: () => "running", fetchImpl: request, progressWatch: false });
    await client.complete({ prompt: "p" });
    expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer old-secret");
  });

  it.each([false, true])("keeps an unreadable record diagnostic-only (%s stream)", async stream => {
    writeFileSync(coreSessionPath(dataDir, "chat"), "{busy"); foreign();
    const refresh = vi.fn(async () => "new-secret");
    const request = vi.fn<typeof fetch>(async () => new Response("echo old-secret new-secret", { status: 401 }));
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "old-secret", ownEngineState: () => "core_session", refreshApiKey: refresh, fetchImpl: request, progressWatch: false });
    const error = await (stream ? client.completeStream({ prompt: "p" }).next() : client.complete({ prompt: "p" })).catch(e => e);
    expect(error).toBeInstanceOf(LlamaServerError);
    expect(error.ownEngine).toBe("core_session");
    expect(error.message).toContain("could not be authenticated");
    expect(request).toHaveBeenCalledTimes(1);
    expect(new Headers(request.mock.calls[0]![1]?.headers).has("authorization")).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(/old-secret|new-secret/);
  });

  it("does not refresh the owner after a different process takes the port", async () => {
    const refresh = vi.fn(async () => "new-secret");
    const request = vi.fn<typeof fetch>(async () => { foreign(); return new Response("", { status: 401 }); });
    const client = new LlamaServerClient({ baseUrl: URL, ownEngineState: () => "running", refreshApiKey: refresh, fetchImpl: request, progressWatch: false });
    await expect(client.complete({ prompt: "p" })).rejects.toMatchObject({ status: 401 });
    expect(request).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("rechecks the listener before a physical retry", async () => {
    const request = vi.fn<typeof fetch>(async () => { foreign(); return new Response("", { status: 500 }); });
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "old-secret", ownEngineState: () => "running", fetchImpl: request, completionRetries: 2, completionRetryBackoffMs: 0, progressWatch: false });
    await expect(client.complete({ prompt: "p" })).rejects.toMatchObject({ status: 500 });
    expect(request).toHaveBeenCalledTimes(2);
    expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer old-secret");
    expect(new Headers(request.mock.calls[1]![1]?.headers).has("authorization")).toBe(false);
  });

  it("does not replay a refreshed key after ownership changes during refresh", async () => {
    const refresh = vi.fn(async () => { foreign(); return "new-secret"; });
    const request = vi.fn<typeof fetch>(async () => new Response("", { status: 401 }));
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "old-secret", ownEngineState: () => "running", refreshApiKey: refresh, fetchImpl: request, progressWatch: false });
    await expect(client.complete({ prompt: "p" })).rejects.toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer old-secret");
  });

  it.each(["different", "unknown", "pending"])("sends no key when current identity is %s", async kind => {
    vi.mocked(readEngineIdentity).mockImplementation(async () => {
      if (kind === "pending") { record.awaitingExit = true; save(); }
      return kind === "unknown" ? {} : { pidStartTimeMs: record.pidStartTimeMs! + (kind === "different" ? 1000 : 0), pidExecutable: join(dataDir, "core/versions/v/data/llama-server") };
    });
    const request = vi.fn<typeof fetch>(async () => new Response("", { status: 401 }));
    const refresh = vi.fn(async () => "new-secret");
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "old-secret", ownEngineState: () => "core_session", refreshApiKey: refresh, fetchImpl: request, progressWatch: false });
    await expect(client.complete({ prompt: "p" })).rejects.toMatchObject({ status: 401 });
    expect(new Headers(request.mock.calls[0]![1]?.headers).has("authorization")).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not ask for a new key when a running record's credential was withheld", async () => {
    vi.mocked(readEngineIdentity).mockResolvedValue({});
    const request = vi.fn<typeof fetch>(async () => new Response("", { status: 401 }));
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "old-secret", ownEngineState: () => "running", fetchImpl: request, progressWatch: false });
    const error = await client.complete({ prompt: "p" }).catch(e => e);
    expect(error.message).toContain("could not be authenticated");
    expect(error.message).not.toContain("Set ATOMIC_AGENT_LLAMA_API_KEY");
    expect(error.message).toContain("127.0.0.1");
    expect(error.message).toContain("[::]");
    expect(error.message).not.toMatch(/[\\/]|old-secret/);
  });

  it.each(["chat", "embedding"] as const)("refreshes a verified %s record outside status's lock, then verifies under the lock", async role => {
    if (role === "embedding") { rmSync(coreSessionPath(dataDir, "chat")); writeFileSync(coreSessionPath(dataDir, role), JSON.stringify({ ...record, is_embedding: true })); }
    const phases: boolean[] = [];
    vi.mocked(readEngineIdentity).mockImplementation(async () => {
      phases.push(existsSync(join(dataDir, "core/operation.lock")));
      return { pidStartTimeMs: record.pidStartTimeMs, pidExecutable: join(dataDir, "core/versions/v/data/llama-server") };
    });
    const status = vi.fn(async () => {
      expect(existsSync(join(dataDir, "core/operation.lock"))).toBe(false);
      const current = { ...record, is_embedding: role === "embedding", api_key: "new-secret" };
      writeFileSync(coreSessionPath(dataDir, role), JSON.stringify(current));
      return current;
    });
    expect(await refreshCoreKeyForUrl(dataDir, URL, status)).toBe("new-secret");
    expect(phases).toEqual([false, true]);
    expect(existsSync(join(dataDir, "core/operation.lock"))).toBe(false);
  });

  it("does not change external mode credentials", async () => {
    writeUserConfigFileSync(getUserConfigPath(stateDir), { ...USER_CONFIG_DEFAULTS, localModels: { ...USER_CONFIG_DEFAULTS.localModels, mode: "external", url: URL } });
    resetConfigCache(); foreign();
    const request = vi.fn<typeof fetch>(async () => Response.json({ content: "ok" }));
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "operator-key", fetchImpl: request, progressWatch: false });
    await client.complete({ prompt: "p" });
    expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer operator-key");
    expect(readEngineIdentity).not.toHaveBeenCalled();
  });

  it.each(["chat", "embedding"] as const)("does not ask Core status for an unverified %s listener", async role => {
    if (role === "embedding") { rmSync(coreSessionPath(dataDir, "chat")); writeFileSync(coreSessionPath(dataDir, role), JSON.stringify({ ...record, is_embedding: true })); }
    foreign();
    const status = vi.fn(async () => ({ ...record, api_key: "new-secret" }));
    expect(await refreshCoreKeyForUrl(dataDir, URL, status)).toBeNull();
    expect(status).not.toHaveBeenCalled();
  });

  it.each(["before-status", "after-status"])("cancels the refresh identity probe %s", async phase => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const identity = { pidStartTimeMs: record.pidStartTimeMs, pidExecutable: join(dataDir, "core/versions/v/data/llama-server") };
    vi.mocked(readEngineIdentity).mockImplementation(() => new Promise(() => {}));
    if (phase === "after-status") vi.mocked(readEngineIdentity).mockResolvedValueOnce(identity);
    const status = vi.fn(async () => record);
    let settled = false;
    const pending = refreshCoreKeyForUrl(dataDir, URL, status, controller.signal).then(() => { settled = true; }, () => { settled = true; });
    try {
      await vi.advanceTimersByTimeAsync(0);
      controller.abort();
      await vi.advanceTimersByTimeAsync(20);
      expect(settled).toBe(true);
      expect(status).toHaveBeenCalledTimes(phase === "before-status" ? 0 : 1);
    } finally { await vi.runAllTimersAsync(); await pending; vi.useRealTimers(); }
  });

  it.each([-1000, 1000])("keeps Linux boot/start identity across wall-clock movement %s", async drift => {
    writeFileSync(coreSessionPath(dataDir, "chat"), JSON.stringify({ ...record, pidStartId: "same-boot:42" }));
    vi.mocked(readEngineIdentity).mockResolvedValue({ pidStartId: "same-boot:42", pidStartTimeMs: record.pidStartTimeMs! + drift, pidExecutable: join(dataDir, "core/versions/v/data/llama-server") });
    const request = vi.fn<typeof fetch>(async () => Response.json({ content: "ok" }));
    const client = new LlamaServerClient({ baseUrl: URL, apiKey: "old-secret", ownEngineState: () => "running", fetchImpl: request, progressWatch: false });
    await client.complete({ prompt: "p" });
    expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer old-secret");
  });

  it("includes identity work in a probe's timeout and never fetches after abort", async () => {
    vi.mocked(readEngineIdentity).mockImplementation(() => new Promise(() => {}));
    const request = vi.fn<typeof fetch>(async () => Response.json({}));
    const client = new LlamaServerClient({ baseUrl: URL, ownEngineState: () => "running", fetchImpl: request });
    await expect(client.fetchProps(20)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});

import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdtemp, open, realpath, rename, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { downloadFile } from "../../../local-llm/downloads/download-file.js";
import type { ModelResolution } from "../../audio/whisper-models.js";
import { insideMediaRoot } from "./media-text-admission.js";

export const MEDIA_MODEL_BYTES = 512 * 1024 * 1024;
const MODEL_MS = 600_000;
interface DownloadPolicy { networkAllowed: () => boolean; allowedDownloadOrigin: (url: string) => boolean }
const fail = (): never => { throw new Error("Download locale non disponibile; scegli un modello installato."); };
function allowed(url: string, policy: DownloadPolicy): void {
  const parsed = new URL(url);
  // Plain HTTP is only for an explicitly admitted loopback test server.
  if (parsed.username || parsed.password || parsed.hash ||
      (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && parsed.hostname === "127.0.0.1")) ||
      !policy.networkAllowed() || !policy.allowedDownloadOrigin(url)) fail();
}
/** No ambient bearer tokens. Check live policy at every redirect before fetch. */
export async function fetchMediaModelResponse(url: string, signal: AbortSignal, policy: DownloadPolicy): Promise<Response> {
  for (let hop = 0; hop < 6; hop++) {
    signal.throwIfAborted(); allowed(url, policy);
    const response = await fetch(url, { signal, redirect: "manual", credentials: "omit", headers: { "Accept-Encoding": "identity" } });
    if (signal.aborted) { await response.body?.cancel(); signal.throwIfAborted(); }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location"); await response.body?.cancel(); if (!location) return fail();
      url = new URL(location, url).href; continue;
    }
    if (response.status !== 200 || !response.body) { await response.body?.cancel(); return fail(); }
    return response;
  }
  return fail();
}
/** Bound bytes before the resumable downloader can write an offending chunk. */
export async function* boundedModelChunks(response: Response, maxBytes: number, signal: AbortSignal, policy: DownloadPolicy): AsyncGenerator<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) { await response.body?.cancel(); return fail(); }
  const reader = response.body!.getReader(); let total = 0;
  try {
    for (;;) {
      signal.throwIfAborted(); if (!policy.networkAllowed()) return fail();
      const chunk = await reader.read(); signal.throwIfAborted();
      if (chunk.done) return;
      total += chunk.value.byteLength; if (total > maxBytes || total > MEDIA_MODEL_BYTES) return fail();
      yield chunk.value;
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

/** A private loopback relay keeps download-file's retries/partials unchanged,
 * while enforcing per-hop origins and streaming byte limits without global fetch
 * mutation. It exposes only this one request's model, never any user file. */
export async function downloadMediaModel(model: Extract<ModelResolution, { kind: "download" }>, turnSignal: AbortSignal,
  policy: DownloadPolicy, project: string, verifyPrivateDirectory: (path: string) => Promise<boolean>): Promise<string> {
  const expiry = new AbortController(), timer = setTimeout(() => expiry.abort(), MODEL_MS);
  const signal = AbortSignal.any([turnSignal, expiry.signal]);
  const token = `/${randomBytes(24).toString("hex")}`;
  let folder: string | undefined;
  let used = false; const active = new Set<Promise<void>>();
  const relay = createServer((req, res) => {
    const serve = async (): Promise<void> => {
      try {
        if (used || req.url !== token || req.method !== "GET" || req.headers.range) return fail(); used = true;
        const response = await fetchMediaModelResponse(model.url, signal, policy);
        res.writeHead(200, { "Content-Length": model.model.sizeBytes, "Content-Type": "application/octet-stream" });
        for await (const chunk of boundedModelChunks(response, model.model.sizeBytes, signal, policy)) {
          if (!res.write(chunk)) await once(res, "drain", { signal });
        }
        res.end();
      } catch { res.destroy(); }
    };
    const running = serve(); active.add(running); void running.finally(() => active.delete(running));
  });
  const abort = (): void => { relay.closeAllConnections(); };
  try {
    signal.throwIfAborted(); allowed(model.url, policy);
    if (!Number.isSafeInteger(model.model.sizeBytes) || model.model.sizeBytes <= 0 || model.model.sizeBytes > MEDIA_MODEL_BYTES || !/^[a-f0-9]{64}$/.test(model.model.sha256) ||
        !isAbsolute(model.path) || typeof verifyPrivateDirectory !== "function") return fail();
    const parent = await realpath(dirname(model.path)), destination = join(parent, basename(model.path));
    if (insideMediaRoot(await realpath(project), parent)) return fail();
    const parentPin = await lstat(parent, { bigint: true }); if (!parentPin.isDirectory()) return fail();
    // Same parent means the stage and publication are on the same volume, even
    // when the audio request directory lives on tmpfs or another Windows drive.
    folder = await mkdtemp(join(parent, ".media-model-"));
    const stagePin = await lstat(folder, { bigint: true });
    if (!stagePin.isDirectory() || stagePin.dev !== parentPin.dev || !(await verifyPrivateDirectory(folder))) return fail();
    const checkStage = async (): Promise<void> => {
      const current = await lstat(folder!, { bigint: true });
      if (!current.isDirectory() || current.dev !== stagePin.dev || current.ino !== stagePin.ino ||
          relative(folder!, await realpath(folder!)) !== "" || relative(parent, dirname(folder!)) !== "") return fail();
    };
    await checkStage(); signal.throwIfAborted();
    const staged = join(folder, "model.download");
    await new Promise<void>((resolve, reject) => { relay.once("error", reject); relay.listen(0, "127.0.0.1", resolve); });
    signal.addEventListener("abort", abort, { once: true }); signal.throwIfAborted();
    const address = relay.address(); if (!address || typeof address === "string") return fail();
    await downloadFile(`http://127.0.0.1:${address.port}${token}`, staged, { signal, connections: 1, maxRetries: 0,
      deadlineAt: Date.now() + MODEL_MS, giveUpAfterMs: 1, stallTimeoutMs: 10_000 });
    signal.throwIfAborted(); await checkStage();
    const info = await lstat(staged, { bigint: true });
    if (!info.isFile() || info.size !== BigInt(model.model.sizeBytes)) return fail();
    const handle = await open(staged, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const digest = createHash("sha256");
    try {
      const opened = await handle.stat({ bigint: true }); if (opened.dev !== info.dev || opened.ino !== info.ino || !opened.isFile()) return fail();
      const buffer = Buffer.alloc(256 * 1024); let position = 0;
      while (position < model.model.sizeBytes) {
        signal.throwIfAborted(); const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, model.model.sizeBytes - position), position);
        if (!bytesRead) return fail(); digest.update(buffer.subarray(0, bytesRead)); position += bytesRead;
      }
      const after = await handle.stat({ bigint: true });
      if (after.size !== opened.size || after.mtimeNs !== opened.mtimeNs || after.ctimeNs !== opened.ctimeNs || digest.digest("hex") !== model.model.sha256) return fail();
    } finally { await handle.close(); }
    signal.throwIfAborted(); allowed(model.url, policy);
    const parentAfter = await lstat(parent, { bigint: true });
    if (relative(parent, await realpath(dirname(model.path))) !== "" || parentPin.dev !== parentAfter.dev || parentPin.ino !== parentAfter.ino) return fail();
    await checkStage(); signal.throwIfAborted();
    await rename(staged, destination); return destination;
  } catch { return fail(); }
  finally {
    clearTimeout(timer); expiry.abort(); signal.removeEventListener("abort", abort); relay.closeAllConnections();
    if (relay.listening) await new Promise<void>(resolve => relay.close(() => resolve()));
    await Promise.allSettled([...active]);
    // The entire private stage owns download-file's .part/.part.json/.tmp files.
    if (folder !== undefined) {
      try { await rm(folder, { recursive: true, force: true }); } catch { return fail(); }
    }
  }
}

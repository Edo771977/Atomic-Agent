import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { channel } from "node:diagnostics_channel";
import type { ClientRequest } from "node:http";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import * as config from "../../../../config/index.js";
import { digest, observeListener, readSession, sameFile } from "./host.js";
import { exchange } from "./transport.js";
import { transcribeLocalVision } from "./transcribe.js";

const enabled = process.env.ATOMIC_AGENT_VISION_E2E === "1";
const rounds = Array.from({ length: 20 }, (_, i) => i + 1);

async function clean(root: string, sentinels: string[]) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) await clean(path, sentinels);
    else if (entry.isFile() && !entry.name.endsWith(".gguf")) {
      let tail = Buffer.alloc(0);
      const overlap = Math.max(...sentinels.map(s => Buffer.byteLength(s)));
      for await (const chunk of createReadStream(path)) {
        const bytes = Buffer.concat([tail, chunk]);
        if (sentinels.some(s => bytes.includes(s))) throw Error("sentinel persisted");
        tail = bytes.subarray(-overlap);
      }
    }
  }
}

it.skipIf(!enabled).each(rounds)("real socket, foreign replacement and file identity %i", async () => {
  const dir = await mkdtemp(join(process.env.ATOMIC_AGENT_VISION_TEMP ?? tmpdir(), "vision test "));
  const first = createServer();
  const second = createServer();
  const proxy = createServer();
  const pixels = Buffer.from("SYNTHETIC_PIXEL_" + crypto.randomUUID());
  const sentinels = [pixels.toString(), pixels.toString("base64"), createHash("sha256").update(pixels).digest("hex")];
  const signal = AbortSignal.timeout(10_000);
  let hits = 0;
  let leaks = 0;
  try {
    const project = join(dir, "nested project");
    await mkdir(project);
    await symlink(project, join(dir, "link"), process.platform === "win32" ? "junction" : "dir");
    const file = join(project, "test file");
    await writeFile(file, "abc");
    const alias = join(dir, "link", "test file");
    expect(await sameFile(file, alias)).toBe(true);
    if (process.platform === "win32" && process.env.ATOMIC_AGENT_VISION_SHORT_PATH === "1") {
      const short = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "(New-Object -ComObject Scripting.FileSystemObject).GetFile($env:VISION_TEST_FILE).ShortPath"],
      { encoding: "utf8", windowsHide: true, env: { ...process.env, VISION_TEST_FILE: file } }).trim();
      expect(short).toMatch(/~\d/);
      expect(await sameFile(file, short)).toBe(true);
    }
    expect(await digest(alias, Date.now() + 1000, signal)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    proxy.on("request", (_, res) => { leaks++; res.end(); });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const addr = proxy.address();
    if (!addr || typeof addr === "string") throw Error("missing proxy");
    vi.stubEnv("HTTP_PROXY", "http://127.0.0.1:" + addr.port);
    vi.stubEnv("NO_PROXY", "");
    first.on("request", (req, res) => {
      hits++;
      if (req.url === "/redirect") res.writeHead(307, { Location: process.env.HTTP_PROXY! });
      if (req.url === "/error") res.writeHead(500);
      res.end(req.url === "/ok" ? '{"ok":true}' : sentinels.join(" "));
    });
    first.listen(0, "127.0.0.1");
    await once(first, "listening");
    const address = first.address();
    if (!address || typeof address === "string") throw Error("missing address");
    const target = { host: "127.0.0.1", port: address.port };
    const get = (path: string) => exchange(target, path, "fixture", signal, async () => {});
    expect(await get("/ok")).toEqual({ ok: true });
    for (const path of ["/error", "/redirect"]) await expect(get(path)).rejects.toMatchObject({ message: "unavailable" });
    expect(hits).toBe(3);
    first.close();
    await once(first, "close");

    second.on("connection", socket => socket.on("data", bytes => { leaks += bytes.length; }));
    second.listen(target.port, target.host);
    await once(second, "listening");
    const version = join(dir, "core", "versions", "0.18.6");
    await mkdir(version, { recursive: true });
    await writeFile(join(version, "backend.json"), JSON.stringify({ coreVersion: "0.18.6", backend: "cuda", binary: file }));
    await writeFile(join(dir, "llama-server.launch.json"), JSON.stringify({ pid: process.pid, launchedAt: Date.now(), modelId: "fixture" }));
    await writeFile(join(dir, "core", "chat.json"), JSON.stringify({
      model_id: "fixture", pid: process.pid, pidStartTimeMs: 1, port: target.port, provider: "llamacpp",
      model_path: file, mmproj_path: alias, coreVersion: "0.18.6", api_key: "fixture", is_embedding: false,
    }));
    vi.spyOn(config, "getConfig").mockReturnValue({
      projects: {}, localModels: { mode: "managed", url: "http://127.0.0.1:" + target.port,
        managed: { port: target.port, modelId: "fixture" } }, paths: { localModelsDataDir: dir }, vision: { enabled: true },
    } as ReturnType<typeof config.getConfig>);
    expect(await transcribeLocalVision({ pixels, signal, deadline: Date.now() + 10_000 })).toEqual({ ok: false, reason: "identity" });
    await clean(dir, sentinels);
    expect(leaks).toBe(0);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    for (const server of [first, second, proxy]) { server.closeAllConnections(); server.close(); }
    await rm(dir, { recursive: true, force: true });
  }
});

// A dedicated preloaded test installation, never a request to start a model.
// Keep fixtures outside the state tree. Run contention last on a one-slot server.
const corpus = process.env.ATOMIC_AGENT_VISION_FIXTURES;
const live = enabled && Boolean(corpus);
for (const scenario of ["photo", "blank", "cancel", "busy"] as const) {
  it.skipIf(!live).each(rounds)("resident " + scenario + " %i", async () => {
    const { paths } = config.getConfig();
    const dir = paths.localModelsDataDir;
    const session = readSession(dir);
    if (!session || session.awaitingExit) throw Error("expected an already loaded test server");
    const pixels = await readFile(join(corpus!, scenario === "blank" ? "blank.png" : "photo.png"));
    const expected = (await readFile(join(corpus!, "expected.txt"), "utf8")).trim();
    if (!expected || pixels.byteLength < 128) throw Error("missing test sentinel");
    const sentinels = ["Transcribe only the visible text", "<<NESSUN TESTO>>", expected, pixels.toString("base64").slice(64, 160), createHash("sha256").update(pixels).digest("hex")];
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]);
    const deadline = Date.now() + 60_000;
    const transcribe = () => transcribeLocalVision({ pixels, deadline, signal });
    const sent = channel("http.client.request.start");
    let post: ClientRequest | undefined;
    const abort = (value: unknown) => {
      const req = (value as { request: ClientRequest }).request;
      if (req.path !== "/v1/chat/completions") return;
      post = req;
      setTimeout(() => controller.abort(), 1000);
    };
    try {
      if (scenario === "cancel") {
        sent.subscribe(abort);
        expect(await transcribe()).toEqual({ ok: false, reason: "timeout" });
        expect(controller.signal.aborted && post?.destroyed).toBe(true);
      } else if (scenario === "busy") {
        const chat = (tokens: number) => exchange({ host: "127.0.0.1", port: session.port }, "/completion",
          session.api_key, signal, async socket => { await observeListener(dir, session, socket, signal); },
          JSON.stringify({ prompt: "Count from one upwards.", id_slot: 0, n_predict: tokens, ignore_eos: true, cache_prompt: false }));
        let finished = false;
        const [answer, result] = await Promise.all([chat(2048).finally(() => { finished = true; }),
          transcribe().then(value => { expect(finished).toBe(false); return value; })]);
        expect(result).toEqual({ ok: false, reason: "busy" });
        expect(typeof (answer as { content?: unknown }).content).toBe("string");
        expect(typeof ((await chat(1)) as { content?: unknown }).content).toBe("string");
      } else {
        const result = await transcribe();
        // Keep even failing assertions free of server output.
        if (scenario === "blank") expect(result.ok && "empty" in result).toBe(true);
        else expect(result.ok && "text" in result && result.text.trim() === expected).toBe(true);
      }
    } finally {
      sent.unsubscribe(abort);
      controller.abort();
      await clean(paths.stateDir, sentinels);
      await clean(dir, sentinels);
    }
  }, 90_000);
}

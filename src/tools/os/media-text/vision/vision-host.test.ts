import { once } from "node:events";
import { execFileSync, spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { digest, owner, probePort, sameFile } from "./host.js";
import { exchange } from "./transport.js";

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
    expect(await digest(alias, signal)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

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
    const get = (path: string) => exchange(target, path, "fixture", signal, async () => { });
    expect(await get("/ok")).toEqual({ ok: true });
    for (const path of ["/error", "/redirect"]) await expect(get(path)).rejects.toMatchObject({ message: "unavailable" });
    expect(hits).toBe(3);
    first.close();
    await once(first, "close");

    second.on("connection", socket => socket.on("data", bytes => { leaks += bytes.length; }));
    second.listen(target.port, target.host);
    await once(second, "listening");
    expect(await owner(process.pid, target.port)).toBe(process.pid);
    await expect(probePort(target.port)).rejects.toMatchObject({ reason: "identity" });
    await clean(dir, sentinels);
    expect(leaks).toBe(0);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    for (const server of [first, second, proxy]) { server.closeAllConnections(); server.close(); }
    await rm(dir, { recursive: true, force: true });
  }
});



it.skipIf(!enabled)("never connects to a foreign process holding the candidate port", async () => {
  const foreign = spawn(process.execPath, ["-e", `
    let hits = 0;
    const server = require("node:net").createServer(socket => { hits++; socket.destroy(); });
    server.listen(0, "127.0.0.1", () => process.send(server.address().port));
    process.once("message", () => server.close(() => process.send(hits, () => process.disconnect())));
  `], { windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const exit = once(foreign, "exit");
  try {
    const [port] = await once(foreign, "message");
    expect(await owner(foreign.pid!, port)).toBe(foreign.pid);
    for (const _round of rounds) await expect(probePort(port)).rejects.toMatchObject({ reason: "identity" });
    const answer = once(foreign, "message");
    foreign.send("stop");
    expect((await answer)[0]).toBe(0);
    expect((await exit)[0]).toBe(0);
  } finally {
    if (foreign.exitCode === null) foreign.kill();
    await exit;
  }
});

import { launchWindows } from "./windows.js";

it.skipIf(!enabled || process.platform !== "win32").each(rounds)("stderr reader stays private while another child starts %i", async () => {
  let read = 0n;
  const child = launchWindows({binary: process.execPath, args:["-e","setInterval(()=>{},1000)"],env:{}},
    undefined, handle => { read = handle; });
  try {
    expect(read).not.toBe(0n);
    expect(child.alive()).toBe(true);
    const probe = [
      'const kernel = require("node:ffi").dlopen("kernel32.dll",{PeekNamedPipe:{arguments:["pointer","pointer","uint32","pointer","buffer","pointer"],return:"uint32"}});',
      'process.exitCode = kernel.functions.PeekNamedPipe(BigInt(process.argv[1]),0n,0,0n,Buffer.alloc(4),0n) ? 1 : 0;',
    ].join("\n");
    execFileSync(process.execPath, ["--experimental-ffi","-e",probe,String(read)], { windowsHide:true,stdio:"ignore" });
    expect(child.alive()).toBe(true);
  } finally { await child.stop(); }
});

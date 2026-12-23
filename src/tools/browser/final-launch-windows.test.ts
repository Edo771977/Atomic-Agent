import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vitest";
import { windowsProcessTable } from "../../native/windows-process.js";
import { PlaywrightBackend } from "./playwright-backend.js";

const live = process.platform === "win32" && process.env.ATOMIC_AGENT_SCENARIO_REPLAY_E2E === "1";
const rounds = Array.from({ length: 20 }, (_, i) => i + 1);

function tree(root: number) {
  const table = windowsProcessTable();
  if (!table?.has(root)) throw Error("Missing browser identity");
  const ids = new Set([root]);
  for (const id of ids) for (const row of table.values()) if (row.ppid === id) ids.add(row.pid);
  return [...ids].map(id => table.get(id)!);
}

it.runIf(live).each(rounds)("stops only the browser being launched on Windows, round %i", async () => {
  const dir = await mkdtemp(join(tmpdir(), "browser final "));
  const options = { headless: true, launchTimeoutMs: 15_000, channel: "chrome" as const,
    executablePath: process.env.ATOMIC_AGENT_TEST_CHROME_PATH, userDataDir: join(dir, "nested project", "profile") };
  const owned = new PlaywrightBackend(options);
  let cdpUrl = "";
  const external = new PlaywrightBackend({ ...options, userDataDir: join(dir, "test owner"),
    connectOverCdp: async (url, timeout) => {
      cdpUrl = url;
      const { chromium } = await import("playwright-core");
      return chromium.connectOverCDP(url, { timeout });
    },
  });
  try {
    let ready = false;
    const start = owned.ensureReady().then(() => { ready = true; }, () => {});
    const probe = owned as unknown as { spawnedProc: { pid: number } | null };
    const until = Date.now() + options.launchTimeoutMs;
    while (!probe.spawnedProc && Date.now() < until) await sleep(5);
    expect(ready).toBe(false);
    const before = tree(probe.spawnedProc!.pid);
    await owned.shutdown({ final: true });
    await start;
    expect(ready).toBe(false);
    const after = windowsProcessTable();
    expect(after).toBeDefined();
    expect(before.filter(row => after!.get(row.pid)?.startTime === row.startTime)).toEqual([]);

    // A real, disposable browser owned by the fixture, never a personal profile.
    await external.ensureReady();
    const context = (external as unknown as { context: import("playwright-core").BrowserContext }).context;
    const page = await context.newPage();
    await page.setContent("<title>External test</title>");
    let onAttach!: () => void, resume!: () => void;
    const attached = new Promise<void>(resolve => { onAttach = resolve; });
    const release = new Promise<void>(resolve => { resume = resolve; });
    const client = new PlaywrightBackend({ ...options, connect: "user-chrome", cdpUrl,
      connectOverCdp: async (url, timeout) => {
        const { chromium } = await import("playwright-core");
        const browser = await chromium.connectOverCDP(url, { timeout });
        onAttach();
        await release;
        return browser;
      },
    });
    const connecting = client.ensureReady();
    await Promise.race([attached, connecting]);
    try { await client.shutdown({ final: true }); }
    finally { resume(); }
    await expect(connecting).rejects.toThrow(/shut down/);
    expect(await page.title()).toBe("External test");
  } finally {
    await owned.shutdown({ final: true });
    await external.shutdown({ final: true });
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

it.runIf(live).each(rounds)("releases a stalled CDP socket without touching other connections, round %i", async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No port");
  const cdpUrl = "http://127.0.0.1:" + address.port;
  const client = new PlaywrightBackend({ channel: "chrome", headless: true, launchTimeoutMs: 60_000,
    connect: "user-chrome", cdpUrl, userDataDir: "unused" });
  try {
    const request = once(server, "request");
    const start = client.ensureReady().catch(() => undefined);
    const [incoming] = await request;
    const closed = once(incoming.socket, "close");
    const other = once(server, "request");
    const control = fetch(cdpUrl).then(response => response.text());
    const [, response] = await other;
    await client.shutdown({ final: true });
    const released = await Promise.race([closed.then(() => true), sleep(3_000, false, { ref: false })]);
    response.end("ordinary");
    expect(await control).toBe("ordinary");
    expect(released).toBe(true);
    await start;
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

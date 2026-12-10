import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext } from "playwright-core";
import { PlaywrightBackend } from "./playwright-backend.js";

let backend: PlaywrightBackend | undefined, root: string | undefined;
let stopServer: (() => Promise<void>) | undefined;
afterEach(async () => { await backend?.shutdown(); await stopServer?.(); if (root) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }, 30000);
it("keeps replay UA identical to the main browser while cookies and storage stay separate", async () => {
  const headers: string[] = [];
  const server = createServer((request, response) => { headers.push(request.headers["user-agent"] ?? ""); response.setHeader("Content-Type", "text/html"); response.end("<p>ordinary</p>"); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  stopServer = async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); };
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  root = mkdtempSync(join(tmpdir(), "replay identity with spaces "));
  backend = new PlaywrightBackend({ userDataDir: join(root, "profile"), headless: true, channel: "chrome", noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", launchTimeoutMs: 15000 });
  await backend.navigate({ url });
  const main = (backend as unknown as { context: BrowserContext }).context, mainPage = main.pages()[0]!;
  const other = url.replace("127.0.0.1", "localhost");
  await main.addCookies([{ name: "ordinary-main", value: "main-only", url }, { name: "ordinary-main-other", value: "main-only", url: other }, { name: "unrelated-browser-cookie", value: "inert", url: "http://unrelated.example.invalid/" }]);
  await mainPage.evaluate(() => localStorage.setItem("ordinary-main", "main-only"));
  const mainUA = await mainPage.evaluate(() => navigator.userAgent);
  const cdp = await main.browser()!.newBrowserCDPSession();
  try { const version = await cdp.send("Browser.getVersion"); console.info(JSON.stringify({ proof: "executed", browserVersionUA: version.userAgent, mainUA })); } finally { await cdp.detach(); }
  const replay = await backend.createScenarioReplaySession(new AbortController().signal);
  try {
    await replay.navigate({ url });
    const isolated = (replay as unknown as { context: BrowserContext }).context, replayPage = isolated.pages()[0]!;
    expect((await isolated.cookies()).filter(cookie => cookie.name.startsWith("ordinary-"))).toEqual([]);
    expect(await replayPage.evaluate(() => localStorage.getItem("ordinary-main"))).toBeNull();
    await isolated.addCookies([{ name: "ordinary-replay", value: "replay-only", url }, { name: "ordinary-replay-other", value: "replay-only", url: other }]);
    await replayPage.evaluate(() => localStorage.setItem("ordinary-replay", "replay-only"));
    expect((await main.cookies()).map(cookie => cookie.name).filter(name => name.startsWith("ordinary-")).sort()).toEqual(["ordinary-main", "ordinary-main-other"]);
    expect(await mainPage.evaluate(() => localStorage.getItem("ordinary-replay"))).toBeNull();
    expect(await replayPage.evaluate(() => navigator.userAgent)).toBe(mainUA);
    expect(headers.at(-1)).toBe(mainUA);
  } finally { await replay.shutdown(); }
  await backend.navigate({ url }); expect((await backend.snapshot({ full: true })).text).toContain("ordinary");
}, 30000);

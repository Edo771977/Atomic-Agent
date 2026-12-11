import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { chromium, type Browser, type BrowserContext } from "playwright-core";
import { BrowserRequestGuard } from "./browser-request-guard.js";
import { PlaywrightBackend } from "./playwright-backend.js";
import { findChromeExecutable } from "./find-chrome-executable.js";

let browser: Browser, context: BrowserContext, server: Server, url: string, hits: number;
beforeEach(async () => {
  hits = 0;
  server = createServer((request, response) => {
    if (request.url === "/cached.js") { hits++; response.setHeader("Cache-Control", "public, max-age=3600"); response.setHeader("Content-Type", "text/javascript"); response.end("globalThis.ordinaryCacheValue=1;"); }
    else { response.setHeader("Cache-Control", "no-store"); response.setHeader("Content-Type", "text/html"); response.end('<p>ordinary</p><script src="/cached.js"></script>'); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  const executablePath = process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? findChromeExecutable({ channel: "chrome" })?.path;
  if (!executablePath) throw Error("A real Chromium executable is required.");
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX !== "1" });
  context = await browser.newContext();
});
afterEach(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise<void>(resolve => server.close(() => resolve())); vi.restoreAllMocks(); }, 30000);
it.each(["empty", "blocked", "file"])("keeps HTTP cache across four browser.navigate calls with %s policy", async mode => {
  const backend = new PlaywrightBackend({ userDataDir: "unused-controlled-launch", channel: "chrome", headless: true, launchTimeoutMs: 15000, launchChrome: async () => "http://127.0.0.1:1/fixture", connectOverCdp: async () => browser });
  await backend.setRequestPolicy({ blockedDomains: mode === "empty" ? [] : ["localhost"], allowedDomains: [], ...(mode === "file" ? { localPages: () => null } : {}) }, { sessionId: "cache", workingDir: process.cwd() });
  for (let i=0;i<4;i++) await backend.navigate({ url, waitUntil: "load" });
  expect(hits).toBe(1);
  console.info(JSON.stringify({ proof: "executed", mode, navigations: 4, cachedScriptRequests: hits }));
}, 20000);
it("does not pause personal requests or disable their warmed cache in simulated user-profile mode", async () => {
  const personal = await context.newPage(), agent = await context.newPage();
  const personalUrl = url.replace("127.0.0.1", "localhost");
  await personal.goto(personalUrl); const initial = hits;
  let personalPaused = 0;
  const route = context.route.bind(context);
  const routeSpy = vi.spyOn(context, "route").mockImplementation(async (pattern, handler, options) => route(pattern, async (r, q) => {
    if (q.frame().page() === personal) personalPaused++;
    await handler(r, q);
  }, options));
  const sessions = vi.spyOn(context, "newCDPSession");
  const guard = new BrowserRequestGuard(page => page === agent, () => false);
  guard.update({ policy: { blockedDomains: ["localhost"], allowedDomains: [], userProfile: true }, reader: { sessionId: "personal-cache", workingDir: process.cwd() } });
  await guard.install(context); await guard.bind(agent);
  for (let i=0;i<3;i++) await personal.goto(personalUrl);
  const freshPersonal = await context.newPage(); await freshPersonal.goto(personalUrl);
  expect(await freshPersonal.locator("p").innerText()).toBe("ordinary");
  expect(hits-initial).toBe(0); expect(personalPaused).toBe(0); expect(routeSpy).not.toHaveBeenCalled();
  expect(sessions.mock.calls.some(([page]) => page === personal || page === freshPersonal)).toBe(false);
  console.info(JSON.stringify({ proof: "executed", mode: "simulated user profile", personalRequestsPaused: personalPaused, additionalCachedScriptRequests: hits-initial }));
}, 20000);

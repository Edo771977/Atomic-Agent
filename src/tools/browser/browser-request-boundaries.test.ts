import { afterEach, expect, it } from "vitest";
import { createServer } from "node:https";
import { createSecureContext } from "node:tls";
import type { AddressInfo } from "node:net";
import { chromium, type Browser } from "playwright-core";
import { BrowserRequestGuard } from "./browser-request-guard.js";
import { findChromeExecutable } from "./find-chrome-executable.js";
import { certificate, privateKey } from "./browser-network-fixture.js";
let browser: Browser | undefined;
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { await browser?.close(); for (const close of cleanup.splice(0)) await close(); }, 30000);
async function page() {
  const executablePath = process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? findChromeExecutable({ channel: "chrome" })?.path;
  if (!executablePath) throw Error("A real Chromium executable is required.");
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX !== "1", args: ["--no-proxy-server", "--host-resolver-rules=MAP xn--bcher-kva.de 127.0.0.1"] });
  return (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
}
it("blocks an IDN iframe HTTP request and measures its residual TLS/SNI exposure", async () => {
  let connections = 0, requests = 0; const names: string[] = [];
  const spy = createServer({ cert: certificate, key: privateKey, SNICallback: (name, callback) => { names.push(name); callback(null, createSecureContext({ cert: certificate, key: privateKey })); } }, (_q, r) => { requests++; r.end("ordinary TLS fixture"); });
  spy.on("connection", () => connections++);
  await new Promise<void>(resolve => spy.listen(0, "127.0.0.1", resolve)); cleanup.push(async () => { spy.closeAllConnections(); await new Promise<void>(resolve => spy.close(() => resolve())); });
  const p = await page(), port = (spy.address() as AddressInfo).port;
  // Positive control proves the TLS server and name resolution are reachable.
  await p.goto(`https://xn--bcher-kva.de:${port}/ordinary`); expect(requests).toBeGreaterThan(0);
  await p.goto("about:blank"); const before = { connections, requests, names: names.length };
  const guard = new BrowserRequestGuard(candidate => candidate === p);
  guard.update({ policy: { blockedDomains: ["b\u00fccher.de"], allowedDomains: [] }, reader: { sessionId: "tls", workingDir: process.cwd() } }); await guard.bind(p);
  await p.setContent(`<p>ordinary parent</p><iframe src="https://xn--bcher-kva.de:${port}/blocked"></iframe>`); await p.waitForTimeout(300);
  expect(requests-before.requests).toBe(0); expect(await p.locator("p").innerText()).toBe("ordinary parent");
  console.info(JSON.stringify({ proof: "executed", attempt: "IDN TLS iframe", connections: connections-before.connections, requests: requests-before.requests, tlsNames: names.slice(before.names) }));
}, 20000);

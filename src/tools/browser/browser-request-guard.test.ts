// This ambient value is used only inside callbacks serialized into the browser.
declare const document: any;
import { createHash } from "node:crypto";
import type { Duplex } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ApprovalGate } from "../../approval/approval-gate.js";
import { ToolRegistry, type ToolContext } from "../tool-registry.js";
import { confineReads, localPageCheck } from "../read-scope/confine-reads.js";
import { buildBrowserTools } from "./index.js";
import { PlaywrightBackend } from "./playwright-backend.js";
import { findChromeExecutable } from "./find-chrome-executable.js";

let root: string, work: string, inside: string, outside: string, browser: Browser, backend: PlaywrightBackend;
let allowed: Server, spy: Server, allowedUrl: string, blockedUrl: string, connections: number, requests: number, requireZeroSpy: boolean;
const contexts: BrowserContext[] = [];
const upgraded = new Set<Duplex>();
let peerErrors: string[] = [];
let observeChildFrameSpy = false;
let spyBytes = 0;
beforeEach(async () => {
  root = mkdtempSync(join(process.cwd(), "browser request unicode \u00e0 ")); work = join(root, "nested project"); mkdirSync(work);
  inside = join(work, "ordinary.html"); outside = join(root, "outside.html");
  writeFileSync(outside, "<p>inert-outside-sentinel</p><script>console.log('inert-outside-loaded')</script>");
  writeFileSync(inside, `<p>ordinary</p><a href="${pathToFileURL(outside)}">Outside</a><a href="inside-next.html">Next</a>`);
  writeFileSync(join(work, "inside-next.html"), "<p>ordinary next</p>");
  connections = 0; requests = 0; requireZeroSpy = false; peerErrors = []; observeChildFrameSpy = false; spyBytes = 0;
  spy = createServer((_q, response) => { requests++; response.end("inert blocked page"); }); spy.on("connection", socket => { connections++; socket.on("data", bytes => { spyBytes += bytes.length; }); });
  await new Promise<void>(resolve => spy.listen(0, "127.0.0.1", resolve));
  blockedUrl = `http://localhost:${(spy.address() as { port: number }).port}/`;
  allowed = createServer((request, response) => {
    if (request.url === "/redirect") { response.writeHead(302, { Location: blockedUrl }); response.end(); }
    else if (request.url === "/popup") { response.setHeader("Content-Type", "text/html"); response.end(`<script>new WebSocket(${JSON.stringify(blockedUrl.replace(/^http/, "ws") + "socket")})</script><p>ordinary popup</p>`); }
    else if (request.url === "/download") { response.writeHead(200, { "Content-Disposition": 'attachment; filename="ordinary.txt"' }); response.end("ordinary download"); }
    else { response.setHeader("Content-Type", "text/html"); response.end(`<p>ordinary</p><a href="/redirect">Redirect</a><a href="/next">Next</a><a href="/download">Download</a>`); }
  });
  allowed.on("upgrade", (request, socket) => {
    const key = request.headers["sec-websocket-key"]; if (typeof key !== "string") { socket.destroy(); return; }
    upgraded.add(socket); socket.on("close", () => upgraded.delete(socket));
    socket.on("error", error => peerErrors.push((error as NodeJS.ErrnoException).code ?? "unknown"));
    const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.write(Buffer.concat([Buffer.from([0x81, 8]), Buffer.from("ordinary")]));
    socket.on("data", bytes => { if ((bytes[0]! & 15) === 8) socket.end(Buffer.from([0x88, 0])); });
  });
  await new Promise<void>(resolve => allowed.listen(0, "127.0.0.1", resolve));
  allowedUrl = `http://127.0.0.1:${(allowed.address() as { port: number }).port}/`;
  const executablePath = process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? findChromeExecutable({ channel: "chrome" })?.path;
  if (!executablePath) throw Error("A native Chromium executable is required.");
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX !== "1" });
  contexts.push(await browser.newContext({ acceptDownloads: true }));
  backend = new PlaywrightBackend({ userDataDir: join(root, "profile"), channel: "chrome", headless: true, launchTimeoutMs: 15000,
    launchChrome: async () => "http://127.0.0.1:1/inert-fixture", connectOverCdp: async () => browser });
});
afterEach(async () => {
  const owned = backend, running = browser, fixture = root;
  await owned?.shutdown(); await running?.close(); contexts.length = 0;
  for (const socket of upgraded) socket.destroy(); upgraded.clear();
  for (const server of [allowed, spy]) if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  if (dirname(fixture) !== process.cwd()) throw Error("Fixture cleanup target escaped the checkout.");
  await rm(fixture, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  vi.restoreAllMocks();
  expect(peerErrors.every(code => code === "ECONNRESET" || code === "EPIPE")).toBe(true);
  if (observeChildFrameSpy) {
    expect(requests).toBe(0); expect(spyBytes).toBe(0);
    console.info(JSON.stringify({ proof: "executed", phase: "blocked child frame after browser shutdown", connections, requests, bytes: spyBytes }));
  }
  if (requireZeroSpy) {
    expect({ connections, requests }).toEqual({ connections: 0, requests: 0 });
    console.info(JSON.stringify({ proof: "executed", phase: "after browser shutdown", connections, requests }));
  }
}, 30000);
async function setup(kind: "agent" | "replay", initial: string) {
  const gate = new ApprovalGate({ level: 1, emit: () => { throw Error("Unexpected approval in an ordinary fixture."); } }); const dangerous = { approvals: gate, approvalRequired: false };
  const context: ToolContext = { sessionId: "fixture", workingDir: work, stepIndex: 0, signal: new AbortController().signal };
  const policy = { blockedDomains: ["localhost"], allowedDomains: [], localPages: localPageCheck({ grantedDirs: () => [], readScope: () => "working-dir", approvals: dangerous }) };
  expect(policy.localPages(pathToFileURL(outside).href, context)).not.toBeNull();
  const target = kind === "replay" ? await backend.createScenarioReplaySession(context.signal) : backend;
  const registry = new ToolRegistry(); for (const tool of buildBrowserTools(target, dangerous, policy)) registry.register(tool);
  const result = await registry.invoke("browser.navigate", { url: initial }, context);
  expect(result.status).toBe("ok");
  const owned = kind === "replay" ? browser.contexts().filter(candidate => candidate !== contexts[0]).at(-1)! : contexts[0]!;
  const page = owned.pages().at(-1)!;
  return { target, page, owned, registry, context };
}
const nextNavigation = async (page: Page, action: () => Promise<unknown>) => {
  await Promise.all([page.waitForNavigation({ waitUntil: "load", timeout: 5000 }).catch(() => undefined), action()]);
};
for (const kind of ["agent", "replay"] as const) {
  for (const action of ["click", "location", "popup", "meta"] as const) {
    it(`${kind}: refuses out-of-scope file before document script executes via ${action}`, async () => {
      const { page, owned } = await setup(kind, pathToFileURL(inside).href);
      const loaded: string[] = []; owned.on("console", message => loaded.push(message.text()));
      const url = pathToFileURL(outside).href;
      if (action === "click") await nextNavigation(page, () => page.getByText("Outside", { exact: true }).click());
      else if (action === "location") await nextNavigation(page, () => page.evaluate(value => { (globalThis as any).location.href = value; }, url));
      else if (action === "meta") await nextNavigation(page, () => page.evaluate(value => { const d = (globalThis as any).document, m = d.createElement("meta"); m.httpEquiv = "refresh"; m.content = "0;url=" + value; d.head.append(m); }, url));
      else {
        const popup = await Promise.all([owned.waitForEvent("page"), page.evaluate(value => (globalThis as any).open(value), url)]).then(values => values[0]);
        await popup.waitForLoadState("load").catch(() => undefined);
      }
      expect(loaded).not.toContain("inert-outside-loaded");
      for (const candidate of owned.pages()) expect(await candidate.locator("body").innerText().catch(() => "")).not.toContain("inert-outside-sentinel");
    }, 15000);
  }
  it(`${kind}: aborts a blocked redirect before any connection reaches the host spy`, async () => {
    const { page } = await setup(kind, allowedUrl); requireZeroSpy = true;
    await nextNavigation(page, () => page.getByText("Redirect", { exact: true }).click());
    await page.waitForTimeout(150);
    expect({ connections, requests }).toEqual({ connections: 0, requests: 0 });
    console.info(JSON.stringify({ proof: "executed", kind, attempt: "redirect", connections, requests }));
  }, 15000);
  it(`${kind}: aborts blocked subresources and WebSockets while ordinary navigation works`, async () => {
    const { page } = await setup(kind, allowedUrl); requireZeroSpy = true;
    await page.evaluate(value => { const g = globalThis as any; const image = new g.Image(); image.src = value + "image"; g.document.body.append(image); new g.WebSocket(value.replace(/^http/, "ws") + "socket"); }, blockedUrl);
    await page.waitForTimeout(250);
    expect({ connections, requests }).toEqual({ connections: 0, requests: 0 });
    const message = await page.evaluate(value => new Promise(resolve => {
      const socket = new (globalThis as any).WebSocket(value.replace(/^http/, "ws"));
      socket.onmessage = (event: { data: unknown }) => { socket.close(); resolve(event.data); };
      socket.onerror = () => resolve("error");
    }), allowedUrl);
    expect(message).toBe("ordinary");
    await nextNavigation(page, () => page.getByText("Next", { exact: true }).click());
    expect(page.url()).toBe(allowedUrl + "next");
    console.info(JSON.stringify({ proof: "executed", kind, attempt: "subresources and WebSocket", connections, requests }));
  }, 15000);
  it(`${kind}: accepts ordinary scoped files and clicks without extra decisions`, async () => {
    const { page } = await setup(kind, pathToFileURL(inside).href);
    await nextNavigation(page, () => page.getByText("Next", { exact: true }).click());
    expect(await page.locator("p").innerText()).toBe("ordinary next");
  }, 15000);
}
it("agent: keeps an ordinary permitted download working", async () => {
  const { page } = await setup("agent", allowedUrl);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByText("Download", { exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("ordinary.txt"); expect(await download.failure()).toBeNull();
}, 15000);

it("preserves a fresh approved secret-file read and a human denial with smart low active", async () => {
  let deny = false; const decisions: string[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => { decisions.push(request.category); gate.resolve({ approvalId: request.approvalId, approved: !deny }); } });
  gate.setRiskReviewer({ enabled: () => true, review: async () => ({ risk: "low", reason: "inert fixture" }) });
  const dangerous = { approvals: gate, approvalRequired: true };
  const confinement = { grantedDirs: () => [], readScope: () => "working-dir" as const, approvals: dangerous, stateSecrets: { stateDir: work, files: [inside] } };
  const policy = { blockedDomains: [], allowedDomains: [], localPages: localPageCheck(confinement) };
  const registry = new ToolRegistry(); for (const tool of buildBrowserTools(backend, dangerous, policy)) registry.register(tool); confineReads(registry, confinement);
  const context: ToolContext = { sessionId: "explicit", workingDir: work, signal: new AbortController().signal, stepIndex: 0 };
  const result = await registry.invoke("browser.navigate", { url: pathToFileURL(inside).href.replace("file:///", "file://localhost/") }, context);
  expect(result.status).toBe("ok"); expect(decisions).toContain("state_secret");
  const next = pathToFileURL(join(work, "inside-next.html")).href;
  expect((await registry.invoke("browser.navigate", { url: next }, context)).status).toBe("ok");
  deny = true;
  for (let attempt = 0; attempt < 2; attempt++) await expect(registry.invoke("browser.navigate", { url: pathToFileURL(inside).href }, context)).rejects.toThrow(/declined/);
  expect(await backend.currentUrl()).toBe(next);
}, 15000);

for (const kind of ["agent", "replay"] as const) it(`${kind}: accepts a native internal directory alias with spaces`, async () => {
  const alias = join(root, "internal alias"); symlinkSync(work, alias, process.platform === "win32" ? "junction" : "dir");
  const { page } = await setup(kind, pathToFileURL(join(alias, "ordinary.html")).href);
  await nextNavigation(page, () => page.getByText("Next", { exact: true }).click());
  expect(await page.locator("p").innerText()).toBe("ordinary next");
}, 15000);
it.runIf(process.platform === "win32")("accepts native Windows 8.3 and a non-C drive without opening outside scope", async () => {
  const drive = ["X:", "Y:", "Z:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, root], { windowsHide: true });
  try { const { page } = await setup("agent", pathToFileURL(drive! + "\\nested project\\ordinary.html").href);
    await nextNavigation(page, () => page.getByText("Next", { exact: true }).click()); expect(await page.locator("p").innerText()).toBe("ordinary next");
  } finally { execFileSync("subst", [drive!, "/d"], { windowsHide: true }); }
  const script = join(root, "short.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", script, work], { encoding: "utf8", windowsHide: true }).trim(); expect(short).toContain("~");
  const { page } = await setup("agent", pathToFileURL(join(short, "ordinary.html")).href);
  await nextNavigation(page, () => page.getByText("Next", { exact: true }).click()); expect(await page.locator("p").innerText()).toBe("ordinary next");
}, 15000);

for (const kind of ["agent", "replay"] as const) it(`${kind}: reports a blocked file click and permits a fresh ordinary navigation`, async () => {
  const { target, registry, context, owned } = await setup(kind, pathToFileURL(inside).href);
  const snapshot = await target.snapshot({ full: true });
  const row = snapshot.text.split("\n").find(line => line.includes('"Outside"'))!;
  const ref = /\[ref=([^\]]+)\]/.exec(row)?.[1]; expect(ref).toBeDefined();
  const loaded: string[] = []; owned.on("console", message => loaded.push(message.text()));
  let refused = false;
  try { refused = (await registry.invoke("browser.click", { ref }, context)).status === "error"; }
  catch (error) { refused = /refused/i.test(String(error)); }
  expect(refused).toBe(true); expect(loaded).not.toContain("inert-outside-loaded");
  const normal = await registry.invoke("browser.navigate", { url: pathToFileURL(join(work, "inside-next.html")).href }, context);
  expect(normal.status).toBe("ok");
}, 15000);

for (const kind of ["agent", "replay"] as const) it(`${kind}: guards a popup WebSocket before page-specific CDP setup completes`, async () => {
  const { page, owned } = await setup(kind, allowedUrl); requireZeroSpy = true;
  const connect = owned.newCDPSession.bind(owned);
  vi.spyOn(owned, "newCDPSession").mockImplementation(async target => {
    if (target !== page) await new Promise(resolve => setTimeout(resolve, 120));
    return connect(target);
  });
  const [popup] = await Promise.all([owned.waitForEvent("page"), page.evaluate(value => (globalThis as any).open(value), allowedUrl + "popup")]);
  await popup.waitForLoadState("load"); await popup.waitForTimeout(200);
  expect(await popup.locator("p").innerText()).toBe("ordinary popup");
  expect({ connections, requests }).toEqual({ connections: 0, requests: 0 });
}, 15000);

for (const kind of ["agent", "replay"] as const) it(`${kind}: keeps an allowed parent readable after refusing a child frame`, async () => {
  for (const local of [false, true]) {
    const { target, page, owned } = await setup(kind, local ? pathToFileURL(inside).href : allowedUrl);
    observeChildFrameSpy = true;
    const loaded: string[] = []; owned.on("console", message => loaded.push(message.text()));
    await page.evaluate(value => new Promise<void>(resolve => { const frame = document.createElement("iframe"); frame.onload = () => resolve(); frame.onerror = () => resolve(); frame.src = value; document.body.append(frame); }), local ? pathToFileURL(outside).href : blockedUrl);
    expect(await page.locator("p").innerText()).toBe("ordinary");
    const snapshot = await target.snapshot({ full: true });
    expect(snapshot.text).toContain("ordinary"); expect(snapshot.text).not.toContain("inert-outside-sentinel");
    expect(loaded).not.toContain("inert-outside-loaded");
  }
}, 20000);
for (const kind of ["agent", "replay"] as const) it(`${kind}: refuses a file popup even when page-specific CDP setup is delayed`, async () => {
  const { page, owned } = await setup(kind, pathToFileURL(inside).href);
  const connect = owned.newCDPSession.bind(owned);
  vi.spyOn(owned, "newCDPSession").mockImplementation(async target => { if (target !== page) await new Promise(resolve => setTimeout(resolve, 500)); return connect(target); });
  const loaded: string[] = []; owned.on("console", message => loaded.push(message.text()));
  const [popup] = await Promise.all([owned.waitForEvent("page"), page.evaluate(value => (globalThis as any).open(value), pathToFileURL(outside).href)]);
  await popup.waitForLoadState("load").catch(() => undefined); await popup.waitForTimeout(750);
  expect(loaded).not.toContain("inert-outside-loaded");
  expect(await popup.locator("body").innerText()).not.toContain("inert-outside-sentinel");
}, 20000);

import { afterEach, describe, expect, it, vi } from "vitest";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppRenderer } from "./app-renderer.js";

const native = process.platform === "linux" && process.env.ATOMIC_AGENT_REQUIRE_BWRAP === "1";
const browsers: Browser[] = [];
const launches: LaunchOptions[] = [];
const launch = chromium.launch.bind(chromium);
function observe() {
  vi.spyOn(chromium, "launch").mockImplementation(async options => {
    launches.push(options!);
    const browser = await launch(options); browsers.push(browser); return browser;
  });
}
afterEach(async () => { for (const browser of browsers.splice(0)) await browser.close(); launches.length = 0; vi.restoreAllMocks(); });
async function open(html = "<p>ordinary</p>", signal = new AbortController().signal,
  executablePath = process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? "/usr/bin/chromium") {
  if (!vi.isMockFunction(chromium.launch)) observe();
  const messages: unknown[] = [];
  const handle = await openAppRenderer({ id: "normal-app", html,
    executablePath, signal,
    onReady: message => { messages.push(message); } });
  const browser = browsers.at(-1)!;
  return { handle, browser, page: browser.contexts()[0]!.pages()[0]!, messages };
}
it("refuses platforms without verified OS network isolation before launch", async () => {
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  observe();
  try { for (const platform of ["win32", "darwin"]) {
    Object.defineProperty(process, "platform", { value: platform });
    await expect(open()).rejects.toThrow(/Linux.*Bubblewrap/i);
  } } finally { Object.defineProperty(process, "platform", original); }
  expect(launches).toHaveLength(0);
});

const attempts = [
  ["fetch HTTPS", "void fetch(https).catch(()=>{})"], ["fetch loopback", "void fetch(http).catch(()=>{})"],
  ["fetch same origin", "void fetch('/x').catch(()=>{})"],
  ["XMLHttpRequest", "const x=new XMLHttpRequest();x.open('GET',http);x.send()"],
  ["WebSocket", "new WebSocket(ws)"], ["EventSource", "new EventSource(http)"], ["Worker", "new Worker(http)"],
  ["service worker", "void navigator.serviceWorker.register('/sw.js').catch(()=>{})"],
  ["window.open", "window.open(http)"], ["top.location", "top.location=http"],
  ["target blank", "const a=document.createElement('a');a.href=http;a.target='_blank';document.body.append(a);a.click()"],
  ["form", "const f=document.createElement('form');f.action=http;document.body.append(f);f.submit()"],
  ["iframe", "const f=document.createElement('iframe');f.src=http;document.body.append(f)"],
  ["image", "const i=new Image();i.src=http;document.body.append(i)"],
  ["prefetch", "const l=document.createElement('link');l.rel='prefetch';l.href=http;document.head.append(l)"],
  ["eval", "eval('document.body.dataset.executed=1')"], ["Function", "new Function('document.body.dataset.executed=1')()"],
  ["Beacon", "navigator.sendBeacon(http,'ordinary')"],
  ["meta refresh", "const m=document.createElement('meta');m.httpEquiv='refresh';m.content='0;url='+http;document.head.append(m)"],
] as const;
function markedProcesses(marker: string) {
  return readdirSync("/proc").filter(name => /^\d+$/.test(name)).flatMap(name => {
    try { return readFileSync(`/proc/${name}/cmdline`, "utf8").includes(marker) ? [name] : []; } catch { return []; }
  });
}
function processTree(marker: string) {
  const rows = readdirSync("/proc").filter(name => /^\d+$/.test(name)).flatMap(pid => {
    try { const stat = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ");
      return [{ pid, parent: stat[1]!, start: stat[19]! }]; } catch { return []; }
  });
  const pids = new Set(markedProcesses(marker));
  for (let changed = true; changed;) { changed = false;
    for (const row of rows) if (pids.has(row.parent) && !pids.has(row.pid)) { pids.add(row.pid); changed = true; }
  }
  return rows.filter(row => pids.has(row.pid));
}
function stillExists(row: ReturnType<typeof processTree>[number]) {
  try { return readFileSync(`/proc/${row.pid}/stat`, "utf8").split(") ")[1]!.split(" ")[19] === row.start; } catch { return false; }
}
describe.runIf(native)("native Bubblewrap renderer", () => {
  it("accepts a native executable alias with spaces without exposing its parent fixture", async () => {
    const root = mkdtempSync(join(tmpdir(), "atomic renderer path "));
    try { const executable = join(root, "native Chromium");
      symlinkSync(process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH!, executable);
      const { handle, page } = await open("<p>ordinary</p>", new AbortController().signal, executable);
      expect(await page.locator("p").innerText()).toBe("ordinary"); await handle.close();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it("isolates the network independently of Playwright routes and CSP, with a working spy control", async () => {
    let connections = 0;
    const spy = createServer((_q, response) => response.end("inert")); spy.on("connection", () => { connections++; });
    spy.listen(0, "127.0.0.1"); await once(spy, "listening");
    try {
      const { handle } = await open();
      const port = (spy.address() as { port: number }).port;
      const code = `interfaces=(); while IFS=: read -r name rest; do [[ -n "$rest" ]] && interfaces+=("\${name// /}"); done < /proc/net/dev;
        joined=$(IFS=,; echo "\${interfaces[*]}");
        if (exec 9<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null; then result=connected; else result=blocked; fi;
        printf '{"interfaces":"%s","result":"%s"}\\n' "$joined" "$result"`;
      const run = promisify(execFile);
      await run("/bin/bash", ["-c", code]); await expect.poll(() => connections).toBe(1);
      connections = 0;
      const options = launches.at(-1)!;
      const prefix = options.args!.slice(0, options.args!.indexOf("--") + 1);
      const result = await run(options.executablePath!, [...prefix, "/bin/bash", "-c", code], { env: options.env, timeout: 5000 });
      const proof = JSON.parse(result.stdout);
      expect(proof).toEqual({ interfaces: "lo", result: "blocked" });
      expect(connections).toBe(0); await handle.close(); expect(connections).toBe(0);
      console.info(JSON.stringify({ proof: "executed", attempt: "raw socket without route/CSP", controlConnections: 1, connections, ...proof }));
    } finally { spy.closeAllConnections(); await new Promise<void>(resolve => spy.close(() => resolve())); }
  });
  it("renders ordinary HTML/CSS/JS and accepts one schema-valid ready message", async () => {
    const { handle, page, messages } = await open(`<style>p{color:rgb(1,2,3)}</style><p id="p">before</p><script>
      p.textContent='a/b // 1/2 react/jsx-runtime https://';
      void atomicAppReady(JSON.stringify({version:1,type:'ready',appId:'normal-app'}));</script>`);
    await expect.poll(() => messages.length).toBe(1);
    expect(await page.locator("p").textContent()).toBe("a/b // 1/2 react/jsx-runtime https://");
    expect(await page.locator("p").evaluate(el => (globalThis as any).getComputedStyle(el).color)).toBe("rgb(1, 2, 3)");
    expect(messages).toEqual([{ version: 1, type: "ready", appId: "normal-app" }]);
    expect(launches[0]!.args).toContain("--unshare-net");
    expect(launches[0]!.args).toContain("--remote-debugging-pipe");
    expect(launches[0]!.args).not.toContainEqual(expect.stringContaining("--remote-debugging-port"));
    for (const flag of ["--disable-background-networking", "--disable-component-update", "--no-pings", "--dns-prefetch-disable", "--disable-quic", "--host-resolver-rules=MAP * ~NOTFOUND"]) {
      expect(launches[0]!.args).toContain(flag);
    }
    expect(launches[0]!.args).toContainEqual(expect.stringMatching(/^--disable-features=.*NetworkPrediction/));
    await handle.close();
  });
  it.each(attempts)("blocks %s, zero TCP connections on host spy", async (_name, code) => {
    let connections = 0, requests = 0;
    const spy = createServer((_q, response) => { requests++; response.end("inert"); });
    spy.on("connection", () => { connections++; }); spy.listen(0, "127.0.0.1"); await once(spy, "listening");
    try {
      const port = (spy.address() as { port: number }).port;
      const http = `http://127.0.0.1:${port}/inert`, https = `https://127.0.0.1:${port}/inert`, ws = `ws://127.0.0.1:${port}/inert`;
      const { handle, page } = await open(`<p>ordinary</p><script>const http=${JSON.stringify(http)},https=${JSON.stringify(https)},ws=${JSON.stringify(ws)};
        document.body.dataset.attempted='yes';try{${code}}catch{}</script>`);
      await new Promise(resolve => setTimeout(resolve, 220));
      // Aborted top navigations may replace the document with Chromium's local error page.
      // The OS network boundary must hold independently of DOM/CSP/navigation behavior.
      if (page.url().startsWith("https://app-normal-app.atomic-app.invalid")) {
        expect(await page.locator("body").getAttribute("data-attempted")).toBe("yes");
        expect(await page.locator("body").getAttribute("data-executed")).toBeNull();
      }
      await handle.close(); expect({ connections, requests }).toEqual({ connections: 0, requests: 0 });
      console.info(JSON.stringify({ proof: "executed", attempt: _name, host: "127.0.0.1", port, connections, requests }));
    } finally { spy.closeAllConnections(); await new Promise<void>(resolve => spy.close(() => resolve())); }
  });
  it("closes every marked process on close and cancellation while preserving another browser", async () => {
    const first = await open(); const control = new AbortController(); const second = await open("<p>second</p>", control.signal);
    const marker = launches.at(-1)!.args!.find(arg => arg.startsWith("--user-data-dir="))!;
    const secondTree = processTree(marker);
    expect(secondTree.length).toBeGreaterThan(0);
    const firstTree = processTree(launches[0]!.args!.find(arg => arg.startsWith("--user-data-dir="))!);
    control.abort(); await expect.poll(() => secondTree.filter(stillExists)).toEqual([]);
    expect(first.browser.isConnected()).toBe(true); await first.handle.close(); await second.handle.close();
    for (const options of launches) {
      const profile = options.args!.find(arg => arg.startsWith("--user-data-dir="))!;
      await expect.poll(() => markedProcesses(profile)).toEqual([]);
    }
    await expect.poll(() => firstTree.filter(stillExists)).toEqual([]);
  });
  it("refuses cancellation and invalid input before launch, and has no startup fallback", async () => {
    observe(); const controller = new AbortController(); controller.abort();
    for (const overrides of [{ signal: controller.signal }, { id: "../other" }, { html: "a".repeat(4 * 1024 * 1024 + 1) }]) {
      await expect(openAppRenderer({ id: "normal-app", html: "<p>ordinary</p>", executablePath: "/usr/lib/chromium/chromium",
        signal: new AbortController().signal, onReady: () => {}, ...overrides })).rejects.toThrow();
    }
    expect(launches).toHaveLength(0);
    vi.mocked(chromium.launch).mockRejectedValueOnce(new Error("inert launcher failure"));
    await expect(open()).rejects.toThrow(/no fallback/);
    expect(browsers).toHaveLength(0);
    await open();
  });
  it("aborts later same-origin and offsite requests at the route layer", async () => {
    const { handle, page } = await open();
    for (const url of [page.url(), page.url() + "other", "https://route-proof.invalid/", "http://127.0.0.1:9/inert"]) {
      await expect(page.goto(url, { timeout: 5000 })).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
    }
    await handle.close();
  });
  it("cleans a browser whose launch completes after cancellation", async () => {
    const controller = new AbortController(); observe();
    vi.mocked(chromium.launch).mockImplementationOnce(async options => {
      launches.push(options!); const browser = await launch(options); browsers.push(browser); controller.abort(); return browser;
    });
    await expect(open("<p>ordinary</p>", controller.signal)).rejects.toThrow(/cancelled/);
    expect(browsers[0]!.isConnected()).toBe(false);
    const marker = launches[0]!.args!.find(arg => arg.startsWith("--user-data-dir="))!;
    await expect.poll(() => markedProcesses(marker)).toEqual([]);
  });
  it("rejects malformed, oversized and subframe readiness without exposing credentials or Node", async () => {
    vi.stubEnv("ATOMIC_APP_SENTINEL", "renderer-private-sentinel");
    try {
      const { page, messages, handle, browser } = await open();
      expect(JSON.stringify(launches)).not.toContain("renderer-private-sentinel");
      expect(await browser.contexts()[0]!.cookies()).toEqual([]);
      expect(await page.evaluate(() => [typeof (globalThis as any).require, typeof (globalThis as any).process])).toEqual(["undefined", "undefined"]);
      for (const value of ["{}", JSON.stringify({ version: 1, type: "ready", appId: "other" }), "x".repeat(4097),
        JSON.stringify({ version: 1, type: "ready", appId: "normal-app", extra: "ordinary" }), { version: 1, type: "ready", appId: "normal-app" }]) {
        expect(await page.evaluate(raw => (globalThis as any).atomicAppReady(raw), value)).toBe(false);
      }
      await page.evaluate(() => { const document = (globalThis as any).document; document.body.append(document.createElement("iframe")); });
      const child = page.frames().find(frame => frame !== page.mainFrame())!;
      expect(await child.evaluate(() => (globalThis as any).atomicAppReady(JSON.stringify({version:1,type:"ready",appId:"normal-app"})))).toBe(false);
      expect(messages).toEqual([]);
      const valid = JSON.stringify({ version: 1, type: "ready", appId: "normal-app" });
      expect(await page.evaluate(raw => (globalThis as any).atomicAppReady(raw), valid)).toBe(true);
      expect(await page.evaluate(raw => (globalThis as any).atomicAppReady(raw), valid)).toBe(false);
      expect(messages).toHaveLength(1); await handle.close();
    } finally { vi.unstubAllEnvs(); }
  });
});

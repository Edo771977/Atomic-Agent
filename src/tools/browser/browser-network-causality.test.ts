import { expect, it, vi } from "vitest";
import { chromium, type Browser } from "playwright-core";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, mkdirSync, copyFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { ApprovalGate } from "../../approval/approval-gate.js";
import { ToolRegistry } from "../tool-registry.js";
import { PlaywrightBackend } from "./playwright-backend.js";
import { buildBrowserTools } from "./index.js";
import { BrowserRequestGuard } from "./browser-request-guard.js";
import { BrowserChildTargetGuard } from "./browser-child-target-guard.js";
import { destinationChains } from "../../../scripts/netlog-destination-chain.mjs";
import { buildChromeLaunchArgs } from "./build-chrome-launch-args.js";
import { decorateChromeProfile } from "./decorate-chrome-profile.js";
import { findChromeExecutable } from "./find-chrome-executable.js";
import { pickAvailableLoopbackPort, spawnChrome, type RunningChrome } from "./spawn-chrome.js";

// Diagnostic only: owned inert loopback fixtures, real guard, no personal Chrome.
// Opt-in native measurement, like browser-network-observation: not a CI gate.
const observe = process.env.ATOMIC_AGENT_BROWSER_OBSERVATION === "1" ? it : it.skip;
const listen = (server: Server) => new Promise<number>(resolve => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
for (const mode of ["positive", "blocked-no-hint", "blocked-prediction-off"] as const) observe(`follows destination dependencies for ${mode} with owned launch flags, local spy and NetLog`, async () => {
  const root = mkdtempSync(join(tmpdir(), "browser observation città "));
  const netlog = join(root, "netlog.json");
  const profile = join(root, "profile");
  const phases: Array<{ phase: string; ms: number }> = [], began = performance.now(), wallEpochMs = Date.now();
  const phase = (value: string) => phases.push({ phase: value, ms: Math.round((performance.now() - began) * 100) / 100 });
  const bind = BrowserRequestGuard.prototype.bind;
  const bindingSpy = vi.spyOn(BrowserRequestGuard.prototype, "bind").mockImplementation(async function (this: BrowserRequestGuard, ...args) { phase("page-bind-start"); await bind.apply(this, args); phase("page-bind-end"); });
  const childPrototype = BrowserChildTargetGuard.prototype as unknown as { activate: (...args: unknown[]) => Promise<void> };
  const activate = childPrototype.activate;
  const childSpy = vi.spyOn(childPrototype, "activate").mockImplementation(async function (this: BrowserChildTargetGuard, ...args) { phase("child-activation-start"); await activate.apply(this, args); phase("child-activation-end"); });
  let tcp = 0, http = 0, bytes = 0, downloads = 0;
  const sockets = new Set<import("node:net").Socket>();
  const spy = createServer((_request, response) => { http++; phase("spy-http"); response.setHeader("Content-Type", "text/html"); response.end("<p>permitted child</p>"); });
  spy.on("connection", socket => { tcp++; phase("spy-tcp"); sockets.add(socket); socket.on("close", () => sockets.delete(socket)); socket.on("data", data => { bytes += data.length; }); });
  let origin: Server | undefined, running: RunningChrome | undefined, connected: Browser | undefined;
  let backend: PlaywrightBackend | undefined;
  let closeCdp: Awaited<ReturnType<Browser["newBrowserCDPSession"]>> | undefined;
  try {
    const spyPort = await listen(spy), peer = `http://localhost:${spyPort}/`;
    origin = createServer((request, response) => {
      if (request.url === "/asset.js") { downloads++; response.setHeader("Cache-Control", "max-age=600"); response.setHeader("Content-Type", "application/javascript"); response.end("document.documentElement.dataset.ordinary='loaded'"); return; }
      response.setHeader("Content-Type", "text/html"); response.setHeader("Cache-Control", "no-store");
      response.end(`<p>ordinary permitted page</p><script src="/asset.js"></script><iframe src="${peer}"></iframe>`);
    });
    const port = await listen(origin), executablePath = process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? findChromeExecutable({ channel: "chrome" })?.path;
    if (!executablePath) throw Error("Native Chromium is required for this measurement.");
    const cdpPort = await pickAvailableLoopbackPort(); decorateChromeProfile(profile);
    const args = buildChromeLaunchArgs({ cdpPort, userDataDir: profile, headless: true, noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", extraArgs: [`--log-net-log=${netlog}`] });
    if (mode === "blocked-prediction-off") { const index = args.findIndex(arg => arg.startsWith("--disable-features=")); args[index] += ",LoadingPredictorUseLocalPredictions,LoadingPredictorUseOptimizationGuide,LoadingPreconnectToRedirectTarget,LoadingPredictorPrefetch"; }
    backend = new PlaywrightBackend({ userDataDir: profile, channel: "chrome", headless: true, launchTimeoutMs: 15000,
      launchChrome: async () => { phase("launch"); running = await spawnChrome({ executablePath, args, cdpPort, userDataDir: profile, readinessTimeoutMs: 15000 }); phase("cdp-ready"); return running.cdpUrl; },
      connectOverCdp: async endpoint => { connected = await chromium.connectOverCDP(endpoint); closeCdp = await connected.newBrowserCDPSession(); closeCdp.on("Target.targetCreated", () => phase("target-created")); await closeCdp.send("Target.setDiscoverTargets", { discover: true }); return connected; } });
    const gate = new ApprovalGate({ level: 1, emit: () => { throw Error("Unexpected approval for permitted local content"); } });
    const registry = new ToolRegistry();
    for (const tool of buildBrowserTools(backend, { approvals: gate, approvalRequired: false }, { blockedDomains: mode === "positive" ? ["unrelated.invalid"] : ["localhost"], allowedDomains: [] })) registry.register(tool);
    const context = { sessionId: "observation", workingDir: root, stepIndex: 0, signal: new AbortController().signal };
    const durations: number[] = [];
    for (let i = 0; i < 4; i++) {
      const started = performance.now(); phase(`navigate-${i}`);
      expect((await registry.invoke("browser.navigate", { url: `http://127.0.0.1:${port}/?pass=${i}` }, context)).status).toBe("ok");
      durations.push(performance.now() - started);
      const page = connected!.contexts()[0]!.pages().at(-1)!;
      expect(await page.locator("p").first().innerText()).toBe("ordinary permitted page");
      expect(await page.locator("html").getAttribute("data-ordinary")).toBe("loaded");
      if (mode === "positive") expect(await page.frameLocator("iframe").locator("p").innerText()).toBe("permitted child");
    }
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(downloads).toBe(1);
    if (mode === "positive") { expect(tcp).toBeGreaterThan(0); expect(http).toBe(4); expect(bytes).toBeGreaterThan(0); }
    if (mode !== "positive") expect({ http, bytes }).toEqual({ http: 0, bytes: 0 });
    await closeCdp!.send("Browser.close").catch(() => undefined);
    if (running?.proc.exitCode === null) await Promise.race([once(running.proc, "exit"), new Promise((_, reject) => setTimeout(() => reject(Error("Owned Chrome did not exit")), 5000))]);
    const log = JSON.parse(readFileSync(netlog, "utf8")) as { constants: { logEventTypes: Record<string, number> }; events: Array<{ type: number; phase: number; time: string; source: { id: number; type: number }; params?: { is_preconnect?: boolean; source_dependency?: { id: number; type: number } } }> };
    if (process.env.ATOMIC_AGENT_NETLOG_EVIDENCE_DIR) { mkdirSync(process.env.ATOMIC_AGENT_NETLOG_EVIDENCE_DIR, { recursive: true }); copyFileSync(netlog, join(process.env.ATOMIC_AGENT_NETLOG_EVIDENCE_DIR, `${mode}-${Date.now()}.json`)); }
    const names = new Map(Object.entries(log.constants.logEventTypes).map(([name, id]) => [id, name]));
    const selected = log.events.filter(event => /PRECONNECT|TCP_CONNECT|HTTP_STREAM_JOB|URL_REQUEST_START_JOB/.test(names.get(event.type) ?? ""));
    const eventCounts: Record<string, number> = {};
    for (const event of selected) { const name = names.get(event.type)!; eventCounts[name] = (eventCounts[name] ?? 0) + 1; }
    const preconnectJobs = selected.filter(event => event.params?.is_preconnect === true).length;
    console.info(JSON.stringify({ proof: "executed", fixture: "owned inert loopback iframe without hints", mode, version: connected?.version(), tcp, http, bytes, downloads, durations, phases, wallEpochMs, netlogTimeTickOffset: (log.constants as unknown as { timeTickOffset?: string }).timeTickOffset, eventCounts, preconnectJobs,
      // NetLog time uses its own clock. Preserve dependency IDs, not payload/URLs.
      destinationChains: destinationChains(log as unknown as Parameters<typeof destinationChains>[0], spyPort),
      events: selected.slice(0, 100).map(event => ({ name: names.get(event.type), phase: event.phase, time: event.time, source: event.source, dependency: event.params?.source_dependency })) }));
  } finally {
    bindingSpy.mockRestore(); childSpy.mockRestore();
    await closeCdp?.send("Browser.close").catch(() => undefined); await backend?.shutdown(); await connected?.close().catch(() => undefined);
    const proc = running?.proc;
    if (proc?.pid && proc.exitCode === null && proc.signalCode === null) {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true }); else proc.kill("SIGKILL");
      await Promise.race([once(proc, "exit").catch(() => undefined), new Promise(resolve => setTimeout(resolve, 2000))]);
    }
    for (const socket of sockets) socket.destroy();
    for (const server of [origin, spy]) if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}, 30000);

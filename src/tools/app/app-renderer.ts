/** #2047 sw4. Host API only: no catalog, agent browser, filesystem bridge or UI. */
import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, sep } from "node:path";
import type { Browser } from "playwright-core";
import { loadPlaywrightCore } from "../../native/load-playwright-core.js";
import { findBwrap } from "../../sandbox/os-sandbox.js";
import { APP_MAX_BYTES } from "./app-format.js";
import { appRendererPolicy, parseAppRendererMessage } from "./app-render-policy.js";

type Ready = NonNullable<ReturnType<typeof parseAppRendererMessage>>;
export interface AppRendererOptions {
  id: string;
  /** Already admitted immutable page bytes, never a path. Host owns read scope/approval. */
  html: string;
  /** Trusted installed Chromium executable; never an app-supplied argument. */
  executablePath: string;
  signal: AbortSignal;
  onReady: (message: Ready) => void;
}
export interface AppRendererHandle { close(): Promise<void>; preview(): Promise<Buffer> }

export async function openAppRenderer(options: AppRendererOptions): Promise<AppRendererHandle> {
  if (process.platform !== "linux") throw new Error("App renderer requires Linux with verified Bubblewrap network isolation; this platform is unavailable.");
  const { id, html, signal, onReady } = options;
  const policy = appRendererPolicy(id);
  if (signal.aborted || typeof html !== "string" || html.length > APP_MAX_BYTES || Buffer.byteLength(html, "utf8") > APP_MAX_BYTES ||
      !isAbsolute(options.executablePath) || typeof onReady !== "function") throw new Error("App renderer refused.");
  const bwrap = findBwrap();
  if (!bwrap) throw new Error("App renderer requires Linux Bubblewrap network isolation; install the system bubblewrap package.");
  let executable: string;
  try { executable = realpathSync(options.executablePath); } catch { throw new Error("App renderer requires an installed native Chromium executable."); }
  // A virtual HTTPS document is fulfilled from memory. It never has a network server.
  const origin = `https://app-${id}.atomic-app.invalid/`;
  const args = ["--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-net",
    "--cap-drop", "ALL", "--die-with-parent", "--new-session"];
  // A fresh mount namespace: no home, app store, runtime sockets, /etc credentials or workspace.
  for (const path of ["/usr", "/bin", "/lib", "/lib64", "/etc/fonts", "/etc/ld.so.cache"]) {
    if (existsSync(path)) args.push("--ro-bind", path, path);
  }
  args.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--tmpfs", "/run", "--dir", "/home/app");
  const binaryDir = dirname(executable);
  if (!["/usr", "/bin", "/lib", "/lib64"].some(root => binaryDir === root || binaryDir.startsWith(root + sep))) {
    if (["/", "/home", "/tmp", "/run"].includes(binaryDir)) throw new Error("App renderer requires a dedicated native Chromium installation directory.");
    args.push("--ro-bind", binaryDir, binaryDir);
  }
  args.push("--chdir", "/tmp", "--remount-ro", "/", "--", executable,
    // Bubblewrap confines the entire process tree; Chromium's nested sandbox is unnecessary here.
    "--no-sandbox", "--headless", "--disable-dev-shm-usage", "--no-startup-window", "--remote-debugging-pipe",
    `--user-data-dir=/tmp/atomic-app-${randomUUID()}`, "--disable-background-networking", "--disable-component-update",
    "--disable-domain-reliability", "--disable-sync", "--no-first-run", "--no-default-browser-check", "--no-pings",
    "--dns-prefetch-disable", "--disable-quic", "--disable-extensions", "--disable-breakpad", "--disable-crash-reporter",
    "--disable-features=NetworkPrediction,PreconnectToSearch,Prerender2,SpeculationRulesPrefetch,OptimizationHints,MediaRouter,AutofillServerCommunication",
    "--host-resolver-rules=MAP * ~NOTFOUND", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp");
  let browser: Browser | undefined, closing: Promise<void> | undefined;
  const close = (): Promise<void> => closing ??= (async () => {
    signal.removeEventListener("abort", cancel); await browser?.close();
  })();
  const cancel = () => { if (browser) void close().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const { chromium } = await loadPlaywrightCore();
    if (signal.aborted) throw new Error("App renderer cancelled.");
    // Exactly fd 3/4 carry CDP through bwrap. No debugging TCP endpoint or inherited environment.
    browser = await chromium.launch({ executablePath: bwrap, ignoreDefaultArgs: true, args, headless: true, timeout: 15_000,
      env: { PATH: "/usr/bin:/bin", HOME: "/home/app", XDG_CONFIG_HOME: "/tmp/config", XDG_CACHE_HOME: "/tmp/cache", LANG: "C.UTF-8" } });
    if (signal.aborted) throw new Error("App renderer cancelled.");
    const context = await browser.newContext({ serviceWorkers: "block", permissions: [], acceptDownloads: false,
      viewport: { width: 1280, height: 720 }, storageState: { cookies: [], origins: [] } });
    await context.routeWebSocket("**/*", socket => socket.close());
    const page = await context.newPage();
    let initial = true, delivered = false;
    await context.route("**/*", async route => {
      const request = route.request();
      if (initial && !signal.aborted && request.isNavigationRequest() && request.resourceType() === "document" &&
          request.frame() === page.mainFrame() && !request.redirectedFrom() && request.url() === origin) {
        initial = false;
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": policy.csp,
          "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
          "Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), payment=()" }, body: html });
      } else await route.abort("blockedbyclient");
    });
    context.on("page", popup => { if (popup !== page) void popup.close().catch(() => {}); });
    page.on("dialog", dialog => { void dialog.dismiss().catch(() => {}); });
    page.on("download", download => { void download.cancel().catch(() => {}); });
    await context.exposeBinding("atomicAppReady", (source, raw: unknown) => {
      if (signal.aborted || closing || delivered || source.context !== context || source.page !== page ||
          source.frame !== page.mainFrame() || source.frame.url() !== origin || typeof raw !== "string") return false;
      const message = parseAppRendererMessage(raw, id);
      if (!message) return false;
      delivered = true;
      try { onReady(message); } catch { return false; }
      return true;
    });
    await page.goto(origin, { waitUntil: "load", timeout: 10_000 });
    if (signal.aborted || closing) throw new Error("App renderer cancelled.");
    return Object.freeze({ close, preview: async () => {
      if (signal.aborted || closing) throw new Error("App renderer cancelled.");
      return page.screenshot({ type: "jpeg", quality: 70, animations: "disabled", timeout: 5000 });
    } });
  } catch {
    await close();
    throw new Error(signal.aborted ? "App renderer cancelled." : "App renderer unavailable: Linux Bubblewrap network isolation could not start; no fallback is permitted.");
  }
}

import { realpathSync } from "node:fs";
import type { BrowserContext, CDPSession, Page } from "playwright-core";
import { invalidLocalFileUrlReason, localFileOfUrl } from "../read-scope/read-scope-targets.js";
import { checkBrowserHost, normalizeDomainEntry, type BrowserDomainPolicy, type LocalPageReader } from "./browser-domain-policy.js";

import { BrowserChildTargetGuard } from "./browser-child-target-guard.js";

interface PageGuard { cdp: CDPSession; mainFrameId: string; signature: string; hosts: string; fetch: boolean; websocket: boolean; queue: Promise<void> }
export interface BrowserRequestBinding { policy: BrowserDomainPolicy; reader: LocalPageReader }
/** Host-only persistent guards. Bound readers belong to pages, not ambient event callbacks. */
export class BrowserRequestGuard {
  private readonly children = new BrowserChildTargetGuard();
  private readonly bindings = new WeakMap<Page, BrowserRequestBinding>();
  private readonly contexts = new WeakMap<BrowserContext, Promise<void>>();
  private readonly sessions = new WeakMap<Page, Promise<PageGuard>>();
  private readonly refusals = new WeakMap<Page, "file" | "domain">();
  resetRefusal(page: Page): void { this.refusals.delete(page); }
  throwIfRefused(page: Page): void {
    const reason = this.refusals.get(page);
    if (reason) throw new Error(reason === "file"
      ? "Local file navigation refused before reading. Use an explicit browser.navigate call to request human approval."
      : "Navigation refused by browser.blockedDomains before loading target content.");
  }
  private readonly approvedNavigation = new WeakMap<Page, string>();
  async navigate<T>(page: Page, url: string, operation: () => Promise<T>): Promise<T> {
    if (localFileOfUrl(url) === null) return operation();
    this.approvedNavigation.set(page, this.localIdentity(url));
    try { return await operation(); } finally { this.approvedNavigation.delete(page); }
  }
  private latest: BrowserRequestBinding | undefined;
  constructor(private readonly owns: (page: Page) => boolean, private readonly ownsUnattributedRequests = () => true) {}
  update(binding: BrowserRequestBinding): void { this.latest = binding; }
  private blocked(url: string, binding = this.latest): boolean {
    if (!binding) return false;
    try { const parsed = new URL(url);
      return ["http:", "https:", "ws:", "wss:"].includes(parsed.protocol) && checkBrowserHost(parsed.hostname, binding.policy).kind === "blocked";
    } catch { return false; }
  }
  private async binding(page: Page): Promise<BrowserRequestBinding | undefined> {
    const known = this.bindings.get(page); if (known) return known;
    const opener = await page.opener(); return (opener && this.bindings.get(opener)) || this.latest;
  }
  private localIdentity(url: string): string {
    const target = localFileOfUrl(url);
    if (!target || target.startsWith("\\\\")) return url;
    try { return realpathSync.native(target); } catch { return target; }
  }
  private localRefused(page: Page | undefined, url: string, binding = this.latest): boolean {
    if (invalidLocalFileUrlReason(url) !== null) return true;
    if (localFileOfUrl(url) === null) return false;
    if (!binding || binding.policy.userProfile) return true;
    if (localFileOfUrl(url)?.startsWith("\\\\")) return true;
    if (page && this.approvedNavigation.get(page) === this.localIdentity(url)) return false;
    try { return binding.policy.localPages ? binding.policy.localPages(url, binding.reader) !== null : false; }
    catch { return true; }
  }
  private noteRefusal(page: Page, url: string, mainDocument: boolean): void {
    if (mainDocument) this.refusals.set(page, localFileOfUrl(url) !== null ? "file" : "domain");
  }
  async install(context: BrowserContext): Promise<void> {
    if (!this.latest) return;
    let installed = this.contexts.get(context);
    if (!installed) {
      installed = (async () => {
        if (this.ownsUnattributedRequests() && !this.latest?.policy.userProfile && this.latest?.policy.blockedDomains.length) await context.routeWebSocket("**/*", socket => {
          if (this.blocked(socket.url())) socket.close(); else socket.connectToServer();
        });
        context.on("page", page => { void (async () => {
          if (this.owns(page)) await this.bind(page, await this.binding(page));
        })().catch(() => page.close().catch(() => undefined)); });
        await Promise.all(context.pages().filter(this.owns).map(page => this.bind(page)));
      })();
      installed = installed.catch(error => { this.contexts.delete(context); throw error; });
      this.contexts.set(context, installed);
    }
    await installed;
  }
  async bind(page: Page, binding = this.latest, refresh = false): Promise<void> {
    if (!binding || !this.owns(page)) return;
    this.bindings.set(page, binding);
    const hosts = [...new Set(binding.policy.blockedDomains.map(normalizeDomainEntry).filter((value): value is string => value !== null))].sort();
    const fileGuard = !!binding.policy.localPages || binding.policy.userProfile === true;
    const signature = JSON.stringify([hosts, fileGuard]);
    let session = this.sessions.get(page);
    if (!session && !hosts.length && !fileGuard) return;
    if (!session) {
      session = (async () => {
        const cdp = await page.context().newCDPSession(page);
        const { frameTree } = await cdp.send("Page.getFrameTree");
        const mainFrameId = frameTree.frame.id;
        cdp.on("Fetch.requestPaused", event => {
          const current = this.bindings.get(page), url = event.request.url;
          const refused = this.blocked(url, current) || this.localRefused(page, url, current);
          if (refused && event.resourceType === "Document") this.noteRefusal(page, url, event.frameId === mainFrameId);
          void cdp.send(refused ? "Fetch.failRequest" : "Fetch.continueRequest", {
            requestId: event.requestId, ...(refused ? { errorReason: "BlockedByClient" } : {}),
          }).catch(() => undefined);
        });
        return { cdp, mainFrameId, signature: "", hosts: "", fetch: false, websocket: false, queue: Promise.resolve() };
      })();
      session = session.catch(error => { this.sessions.delete(page); throw error; });
      this.sessions.set(page, session);
    }
    const state = await session;
    const operation = state.queue.then(async () => {
      if (state.signature === signature && !refresh) return;
      const urls = hosts.flatMap(host => [`*://${host}/*`, `*://${host}:*/*`, `*://*.${host}/*`, `*://*.${host}:*/*`]);
      const hostSignature = JSON.stringify(hosts);
      if (state.hosts !== hostSignature) {
        await state.cdp.send("Network.setBlockedURLs", { urls }); state.hosts = hostSignature;
      }
      const patterns = [...(fileGuard ? [{ urlPattern: "file:*", requestStage: "Request" as const }] : []),
        ...urls.map(urlPattern => ({ urlPattern, requestStage: "Request" as const }))];
      if (patterns.length) { await state.cdp.send("Fetch.enable", { patterns }); state.fetch = true; }
      else if (state.fetch) { await state.cdp.send("Fetch.disable"); state.fetch = false; }
      if (hosts.length && !state.websocket) {
        await page.routeWebSocket("**/*", socket => {
          if (this.blocked(socket.url(), this.bindings.get(page))) socket.close(); else socket.connectToServer();
        });
        state.websocket = true;
      }
      if (fileGuard || hosts.length) await this.children.bind(page, state.cdp, patterns.map(pattern => pattern.urlPattern), url => {
        const current = this.bindings.get(page); return this.blocked(url, current) || this.localRefused(undefined, url, current);
      });
      state.signature = signature;
    });
    state.queue = operation.catch(() => undefined);
    await operation;
  }
}

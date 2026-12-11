import type { Browser, BrowserContext, CDPSession, Page } from "playwright-core";
/** Pinned in-process Playwright bridge: public CDPSession cannot address flattened child sessions. */
interface FlatSession {
  send(method: string, params?: unknown): Promise<any>;
  on(event: string, callback: (event: any) => void): unknown;
  createChildSession(id: string): FlatSession;
  dispose(): void;
}
function flattened(cdp: CDPSession): FlatSession {
  const bridge = cdp as unknown as { _connection?: { toImpl?: (value: CDPSession) => { _session?: FlatSession } } };
  const raw = bridge._connection?.toImpl?.(cdp)?._session;
  if (!raw || typeof raw.createChildSession !== "function" || typeof raw.send !== "function") throw Error("Chromium flattened target protection is unavailable. Retry with the supported in-process Playwright runtime.");
  return raw;
}
async function send(session: FlatSession, method: string, params?: unknown): Promise<any> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([params === undefined ? session.send(method) : session.send(method, params), new Promise((_, reject) => { timer = setTimeout(() => reject(Error("Target protection activation timed out.")), 5000); timer.unref(); })]); }
  finally { clearTimeout(timer); }
}
interface Owner { page: Page; patterns: string[]; refuses(url: string): boolean }
const filter = ["page", "iframe", "worker", "shared_worker", "service_worker"].map(type => ({ type, exclude: false }));
const autoAttach = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter };
/** No HTTP context route; unknown personal targets never receive request interception. */
export class BrowserChildTargetGuard {
  constructor(private readonly outcome?: (type: string, state: string) => void) {}
  private readonly cdps = new WeakMap<Browser, CDPSession>();
  private readonly disconnects = new WeakMap<Browser, () => void>();
  private readonly observedContexts = new WeakSet<BrowserContext>();
  private readonly primary = new Set<string>();
  private readonly attached = new Map<string, { session: FlatSession; target: string }>();
  private readonly browsers = new WeakMap<Browser, Promise<FlatSession>>();
  private readonly owners = new Map<string, Owner>();
  private readonly contexts = new Map<string, Owner>();
  private readonly sessions = new Map<FlatSession, Owner>();
  private readonly roots = new WeakMap<Page, FlatSession>();
  private observe(session: FlatSession, root: FlatSession, inherited?: Owner): void {
    session.on("Target.attachedToTarget", event => {
      const info = event.targetInfo, owner = inherited ?? this.owners.get(info.openerId) ?? this.contexts.get(info.browserContextId ?? "");
      let child: FlatSession;
      try { child = session.createChildSession(event.sessionId); }
      catch { void send(root, owner ? "Target.closeTarget" : "Target.detachFromTarget", owner ? { targetId: info.targetId } : { sessionId: event.sessionId }).catch(() => undefined); return; }
      this.attached.set(event.sessionId, { session: child, target: info.targetId });
      if (!owner || this.primary.has(info.targetId)) {
        // Even a resume error must not strand an unrelated personal target.
        void send(child, "Runtime.runIfWaitingForDebugger").catch(() => undefined).finally(async () => {
          await send(root, "Target.detachFromTarget", { sessionId: event.sessionId }).catch(() => undefined); child.dispose(); this.attached.delete(event.sessionId);
        }); return;
      }
      this.owners.set(info.targetId, owner); this.sessions.set(child, owner);
      void (async () => {
        await this.activate(child, owner, info.targetId);
        this.observe(child, root, owner);
        await send(child, "Target.setAutoAttach", autoAttach);
        this.outcome?.(info.type, "protected");
        await send(child, "Runtime.runIfWaitingForDebugger");
      })().catch(async () => {
        // Never resume an unprotected target. A failed close leaves this debugger pause intact.
        await send(root, "Target.closeTarget", { targetId: info.targetId }).catch(() => undefined);
        this.outcome?.(info.type, "closed");
      });
    });
    session.on("Target.detachedFromTarget", event => {
      const entry = this.attached.get(event.sessionId);
      if (entry) { this.sessions.delete(entry.session); entry.session.dispose(); this.attached.delete(event.sessionId); if (!this.primary.has(entry.target)) this.owners.delete(entry.target); }
    });
  }
  private async activate(session: FlatSession, owner: Owner, target: string): Promise<void> {
    const refused = (url: string) => (this.owners.get(target) ?? owner).refuses(url);
    session.on("Fetch.requestPaused", event => {
      void send(session, refused(event.request.url) ? "Fetch.failRequest" : "Fetch.continueRequest", {
        requestId: event.requestId, ...(refused(event.request.url) ? { errorReason: "BlockedByClient" } : {}),
      }).catch(() => undefined);
    });
    try { await send(session, "Fetch.enable", { patterns: owner.patterns.map(urlPattern => ({ urlPattern, requestStage: "Request" })) }); }
    catch {
      // Some worker targets have Network but no Fetch domain. Same URL decision, before resume.
      session.on("Network.requestIntercepted", event => {
        void send(session, "Network.continueInterceptedRequest", { interceptionId: event.interceptionId,
          ...(refused(event.request.url) ? { errorReason: "BlockedByClient" } : {}) }).catch(() => undefined);
      });
      await send(session, "Network.enable");
      await send(session, "Network.setRequestInterception", { patterns: [{ urlPattern: "*", interceptionStage: "Request" }] });
    }
  }
  private closedContext(context: BrowserContext): void {
    const browser = context.browser();
    for (const [id, entry] of this.attached) {
      if (this.sessions.get(entry.session)?.page.context() === context) { entry.session.dispose(); this.sessions.delete(entry.session); this.attached.delete(id); }
    }
    for (const [id, owner] of this.owners) if (owner.page.context() === context) { this.owners.delete(id); this.primary.delete(id); }
    for (const [id, owner] of this.contexts) if (owner.page.context() === context) this.contexts.delete(id);
    if (browser && ![...this.owners.values(), ...this.contexts.values()].some(owner => owner.page.context().browser() === browser)) {
      const listener = this.disconnects.get(browser); if (listener) browser.off("disconnected", listener);
      this.disconnects.delete(browser); this.browsers.delete(browser);
      const cdp = this.cdps.get(browser); this.cdps.delete(browser); void cdp?.detach().catch(() => undefined);
    }
  }
  async bind(page: Page, pageCdp: CDPSession, patterns: string[], refuses: Owner["refuses"], wholeContext = false): Promise<void> {
    const browser = page.context().browser(); if (!browser) throw Error("Chromium target protection requires a browser.");
    const { targetInfo } = await pageCdp.send("Target.getTargetInfo");
    const previous = this.owners.get(targetInfo.targetId);
    const owner = previous?.page === page ? Object.assign(previous, { patterns, refuses }) : { page, patterns, refuses };
    this.primary.add(targetInfo.targetId);
    this.owners.set(targetInfo.targetId, owner);
    if (wholeContext) this.contexts.set(targetInfo.browserContextId ?? "", owner);
    const context = page.context();
    if (!this.observedContexts.has(context)) { this.observedContexts.add(context); context.once("close", () => this.closedContext(context)); }
    let connection = this.browsers.get(browser);
    if (!connection) {
      connection = (async () => {
        const cdp = await browser.newBrowserCDPSession(), root = flattened(cdp); this.cdps.set(browser, cdp);
        this.observe(root, root); await send(root, "Target.setAutoAttach", autoAttach);
        const disconnected = () => {
          for (const [id, entry] of this.attached) if (this.sessions.get(entry.session)?.page.context().browser() === browser) { entry.session.dispose(); this.attached.delete(id); }
          for (const [id, entry] of this.owners) if (entry.page.context().browser() === browser) this.owners.delete(id);
          for (const [id, entry] of this.contexts) if (entry.page.context().browser() === browser) this.contexts.delete(id);
          for (const [session, entry] of this.sessions) if (entry.page.context().browser() === browser) this.sessions.delete(session);
          this.cdps.delete(browser); this.browsers.delete(browser); this.disconnects.delete(browser);
        };
        this.disconnects.set(browser, disconnected); browser.once("disconnected", disconnected); return root;
      })();
      connection = connection.catch(error => { this.browsers.delete(browser); throw error; }); this.browsers.set(browser, connection);
    }
    const root = await connection;
    if (!this.roots.has(page)) {
      const session = flattened(pageCdp); this.roots.set(page, session);
      this.observe(session, root, owner); await send(session, "Target.setAutoAttach", autoAttach);
      page.once("close", () => { this.owners.delete(targetInfo.targetId); this.primary.delete(targetInfo.targetId); });
    }
  }
}

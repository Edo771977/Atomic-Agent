import type { Browser, CDPSession, Page } from "playwright-core";
interface Owner { page: Page; patterns: string[]; refuses(url: string): boolean }
interface Child { target: string; owner: Owner; fetch: boolean }
/** Pause new targets only for classification; never enable Fetch on unrelated/personal pages. */
export class BrowserChildTargetGuard {
  private readonly sessions = new WeakMap<Browser, Promise<CDPSession>>();
  private readonly owners = new Map<string, Owner>();
  private readonly children = new Map<string, Child>();
  private readonly pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }>();
  private sequence = 0;
  private async command(cdp: CDPSession, sessionId: string, method: string, params = {}): Promise<unknown> {
    const id = ++this.sequence, key = sessionId + ":" + id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(key); reject(Error("Child target guard timed out.")); }, 5000); timer.unref();
      this.pending.set(key, { resolve, reject, timer });
      void cdp.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id, method, params }) }).catch(error => {
        clearTimeout(timer); this.pending.delete(key); reject(error);
      });
    });
  }
  private connect(browser: Browser): Promise<CDPSession> {
    const existing = this.sessions.get(browser); if (existing) return existing;
    const session = (async () => {
      const cdp = await browser.newBrowserCDPSession();
      browser.once("disconnected", () => {
        for (const [target, owner] of this.owners) if (owner.page.context().browser() === browser) this.owners.delete(target);
        for (const [sessionId, child] of this.children) if (child.owner.page.context().browser() === browser) this.children.delete(sessionId);
      });
      cdp.on("Target.receivedMessageFromTarget", event => {
        const message = JSON.parse(event.message) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: { requestId: string; request: { url: string } } };
        if (message.id !== undefined) {
          const key = event.sessionId + ":" + message.id, pending = this.pending.get(key);
          if (pending) { clearTimeout(pending.timer); this.pending.delete(key); if (message.error) pending.reject(Error(message.error.message)); else pending.resolve(message.result); }
        } else if (message.method === "Fetch.requestPaused" && message.params) {
          const child = this.children.get(event.sessionId), params = message.params;
          if (child) void this.command(cdp, event.sessionId, child.owner.refuses(params.request.url) ? "Fetch.failRequest" : "Fetch.continueRequest", {
            requestId: params.requestId, ...(child.owner.refuses(params.request.url) ? { errorReason: "BlockedByClient" } : {}),
          }).catch(() => undefined);
        }
      });
      cdp.on("Target.detachedFromTarget", event => {
        const child = this.children.get(event.sessionId);
        if (child && this.owners.get(child.target) === child.owner) this.owners.delete(child.target);
        this.children.delete(event.sessionId);
        for (const [key, pending] of this.pending) if (key.startsWith(event.sessionId + ":")) { clearTimeout(pending.timer); pending.reject(Error("Child target closed.")); this.pending.delete(key); }
      });
      cdp.on("Target.attachedToTarget", event => {
        if (!event.waitingForDebugger) return;
        void (async () => {
          // Browser auto-attach is flat; use a second non-flat channel for public CDP commands.
          const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: event.targetInfo.targetId, flatten: false });
          const owner = event.targetInfo.openerId ? this.owners.get(event.targetInfo.openerId) : undefined;
          if (!owner) {
            await cdp.send("Target.detachFromTarget", { sessionId: event.sessionId });
            await this.command(cdp, sessionId, "Runtime.runIfWaitingForDebugger");
            await cdp.send("Target.detachFromTarget", { sessionId }); return;
          }
          const child = { target: event.targetInfo.targetId, owner, fetch: true }; this.children.set(sessionId, child); this.owners.set(child.target, owner);
          try {
            await this.command(cdp, sessionId, "Fetch.enable", { patterns: owner.patterns.map(urlPattern => ({ urlPattern, requestStage: "Request" })) });
            await cdp.send("Target.detachFromTarget", { sessionId: event.sessionId });
            await this.command(cdp, sessionId, "Runtime.runIfWaitingForDebugger");
          } catch { await cdp.send("Target.closeTarget", { targetId: child.target }); }
        })().catch(() => undefined);
      });
      await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "page", exclude: false }] });
      return cdp;
    })();
    const retryable = session.catch(error => { this.sessions.delete(browser); throw error; });
    this.sessions.set(browser, retryable); return retryable;
  }
  async bind(page: Page, pageCdp: CDPSession, patterns: string[], refuses: Owner["refuses"]): Promise<void> {
    const browser = page.context().browser(); if (!browser) throw Error("A Chromium browser is required for the local-file popup guard.");
    const cdp = await this.connect(browser), { targetInfo } = await pageCdp.send("Target.getTargetInfo");
    this.owners.set(targetInfo.targetId, { page, patterns, refuses });
    page.once("close", () => this.owners.delete(targetInfo.targetId));
    // The page's persistent Fetch session is ready; remove the bootstrap interception.
    for (const [sessionId, child] of this.children) if (child.target === targetInfo.targetId) {
      if (child.fetch) { await this.command(cdp, sessionId, "Fetch.disable"); child.fetch = false; }
      await cdp.send("Target.detachFromTarget", { sessionId }); this.children.delete(sessionId);
    }
  }
}

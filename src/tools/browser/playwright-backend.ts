import { compareScenarioField } from "./scenario-value.js";
import type { ScenarioTarget } from "./scenario-contract.js";
import { countStaticText } from "./scenario-static-text.js";
import { currentScenarioRead, type TextState, type ValueState } from "./scenario-check.js";
import { connectUntilShutdown } from "./cdp-start.js";
import { BrowserRequestGuard, type BrowserRequestBinding } from "./browser-request-guard.js";
import type { BrowserDomainPolicy, LocalPageReader } from "./browser-domain-policy.js";
import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../../error-reporting/secret-detector.js";
import type { Browser as PwBrowser, BrowserContext as PwBrowserContext, CDPSession, Frame, Page } from "playwright-core";
import type { BrowserChannel, BrowserConnectMode } from "../../config/index.js";
import { loadPlaywrightCore } from "../../native/load-playwright-core.js";
import { summariseAriaSnapshot } from "./aria-compressor.js";
import { describeElementInPage, toRefDescription } from "./describe-element.js";
import { searchUrlFor } from "./search-engines.js";
import { planShot, type CssRect } from "./screenshot-geometry.js";
import { capturePlannedJpeg, readViewportMetricsInPage } from "./page-capture.js";
import { gotoWithRedirectGuard } from "./goto-with-redirect-guard.js";
import { runPageAction } from "./playwright-page-actions.js";
import { buildChromeLaunchArgs } from "./build-chrome-launch-args.js";
import { pinWebIdentityToBrowser } from "./web-identity.js";
import { isOfflineNetwork } from "../../llm/offline-network.js";
import { clearStaleChromeLocks } from "./clear-stale-chrome-locks.js";
import {
  decorateChromeProfile,
  markChromeProfileCleanExit,
} from "./decorate-chrome-profile.js";
import { findChromeExecutable } from "./find-chrome-executable.js";
import {
  findUserChromeCdpUrl,
  openRemoteDebuggingPage,
  type UserChromeCdpTarget,
} from "./attach-user-chrome.js";
import { UserChromeNotReadyError } from "./user-chrome-endpoint.js";
import { PageDebugLog } from "./page-debug-log.js";
import { watchPageDebugEvents } from "./watch-page-debug.js";
import {
  callSiteToolOnPage,
  installSiteToolCapture,
  listSiteToolsOnPage,
} from "./site-tools-playwright.js";
import {
  currentBrowserScope,
  onBrowserWorkerEnd,
  resolveLaunchHeadless,
  type BrowserHeadlessSetting,
} from "./browser-run-scope.js";
import { ChromeJob } from "./windows-chrome-job.js";
import { TempProfiles, type BrowserProfileChoice } from "./temp-profiles.js";
import {
  BrowserTabLimitError,
  DEFAULT_BROWSER_MAX_TABS,
  MAX_BROWSER_MAX_TABS,
  type BrowserWorkerIsolation,
} from "./worker-tabs.js";
import {
  readAnnotationsOnPage,
  startAnnotateOnPage,
  stopAnnotateOnPage,
} from "./annotate-playwright.js";
import {
  collectSecretFieldValuesInPage,
  ONE_TIME_CODE_HINT,
  redactSecretFieldValues,
  SECRET_AUTOCOMPLETE_TOKENS,
} from "./redact-secret-fields.js";
import {
  pickAvailableLoopbackPort,
  spawnChrome,
  stopChrome,
  type RunningChrome,
} from "./spawn-chrome.js";
import type {
  AnnotateReadInput,
  AnnotateReadResult,
  AnnotateStartResult,
  AriaSnapshot,
  BrowserBackend,
  ClickInput,
  NavigateInput,
  PageActionInput,
  PageActionResult,
  RefDescription,
  RenderHtmlInput,
  RenderHtmlResult,
  ScreenshotInput,
  ScreenshotResult,
  ScrollInput,
  ScrollResult,
  SearchInput,
  SiteToolCallInput,
  SiteToolCallResult,
  SiteToolsListInput,
  SiteToolsListing,
  TabInfo,
  TabsInput,
  TypeInput,
} from "./browser-backend.js";

export interface PlaywrightBackendOptions {
  /** Profile directory to persist cookies/logins across runs. */
  userDataDir: string;
  /** Preferred browser family when auto-detecting the executable. */
  channel: BrowserChannel;
  /** Explicit path to a Chromium-family binary; overrides auto-detection. */
  executablePath?: string | null;
  /**
   * `true` / `false`: always / never headless. `"auto"` (ATO-959): a
   * Chrome started for a turn nobody watches (a cron task, a Telegram or
   * Discord message) is headless; a watched turn gets a window, and a
   * headless Chrome the agent started is reopened with one when a watched
   * turn needs it.
   */
  headless: BrowserHeadlessSetting;
  /**
   * `browser.profile` (default `"agent"`): the profile a session browses
   * in until it picks another with `browser.tabs new` (`temp-profiles.ts`).
   */
  profile?: BrowserProfileChoice;
  /**
   * `browser.workerIsolation` (default `"tabs"`, ATO-961): fusion workers
   * browse in tabs of their own in the agent's profile, or each in its own
   * throwaway context (`"context"`; not in the user's own Chrome).
   */
  workerIsolation?: BrowserWorkerIsolation;
  /** `browser.maxTabs`: tabs the agent may have open at once (default 8). */
  maxTabs?: number;
  /** Overall budget for "spawn + CDP becomes reachable". */
  launchTimeoutMs: number;
  /** When set, attach to a running browser via CDP instead of launching. */
  cdpUrl?: string | null;
  /** Pass `--no-sandbox`; required in some containerised environments. */
  noSandbox?: boolean;
  /**
   * `browser.connect`. `"user-chrome"` attaches to the user's own
   * signed-in Chrome (`cdpUrl` when set, else its DevToolsActivePort)
   * and works only in tabs the agent opened there.
   */
  connect?: BrowserConnectMode;
  /** `browser.userDataDir` for `"user-chrome"`; `null` tries the standard places. */
  userChromeDataDir?: string | null;
  /** Test seam: Playwright's `chromium.connectOverCDP`. */
  connectOverCdp?: (url: string, timeoutMs: number) => Promise<PwBrowser>;
  /** Test seam: where the user's Chrome listens. */
  findUserChrome?: () => Promise<UserChromeCdpTarget>;
  /** Test seam: start the agent's own Chrome and return its CDP address. */
  launchChrome?: (input: { headless: boolean }) => Promise<string>;
}

const TEMP_PROFILE_IN_USER_CHROME =
  'a logged-out profile ("temp") works only in the agent\'s own browser, not in your own Chrome (browser.connect "user-chrome")';

/**
 * How long attaching to the user's Chrome may take: Chrome shows its own
 * "Allow remote debugging?" dialog and waits for the user's click.
 */
const USER_CHROME_CONNECT_TIMEOUT_MS = 60_000;

/**
 * Playwright-backed implementation with "openclaw-style" stealth: we
 * spawn the system Chrome ourselves with a minimal flag set (no
 * `--enable-automation`, no Playwright launcher tweaks) and then attach
 * via `connectOverCDP`. This keeps all high-level Playwright APIs
 * (aria snapshots, locators, etc.) while hiding the automation
 * signature that sites like Cloudflare and DataDome key off of.
 *
 * When the caller provides `cdpUrl`, we simply attach — we never touch
 * a user-managed browser process.
 *
 * In `"user-chrome"` mode the agent is a guest in the user's own browser:
 * it opens its own tab and only ever sees, switches to or closes tabs it
 * opened (and their pop-ups); the user's other tabs never reach a
 * snapshot. Shutdown only disconnects. Cookies, saved passwords and
 * storage are never read: there is no API here for them, and secret
 * field values are masked in every snapshot (`redact-secret-fields.ts`).
 */
export class ScenarioReplaySecretLimitError extends Error {
  constructor() { super("Scenario parameter masking limit or invalid Unicode; close the agent browser before adding fresh values."); }
}

// Desktop gives the entire runtime 4 s. Reserve 3 s for Chrome and
// leave at least another 500 ms for the other teardown phases.
const FINAL_START_GRACE_MS = 500;

export class PlaywrightBackend implements BrowserBackend {
  private context: PwBrowserContext | null = null;
  private spawnedProc: RunningChrome["proc"] | null = null;
  private spawnedUserDataDir: string | null = null;
  private closing: Promise<void> | null = null;
  private readonly finalStop = new AbortController();
  private get finished(): boolean { return this.finalStop.signal.aborted; }
  private checkRunning(): void {
    if (this.finished) throw Error("Browser runtime has shut down.");
  }
  private pendingBrowser: PwBrowser | null = null;
  private ready: Promise<void> | null = null;
  /** `"user-chrome"`: the tabs the agent opened, oldest first, active last. */
  private readonly ownedPages = new Set<Page>();
  /** Throwaway tabs `renderHtml` has open; never the model's active page. */
  private readonly renderPages = new Set<Page>();
  private userProfile = false;
  private openedRemoteDebugging = false;
  /**
   * The browser went away after an attach (the user quit or restarted
   * Chrome, ATO-1260). The next call attaches afresh; in the user's
   * Chrome it does not open the settings page or wait for the switch.
   */
  private lostConnection = false;
  /** Whether the Chrome the agent started is headless; `null` when it started none. */
  private launchedHeadless: boolean | null = null;
  private relaunching: Promise<void> | null = null;
  /** Per-session throwaway profiles (`browser.profile: "temp"`). */
  private readonly tempProfiles = new TempProfiles();
  /** `workerIsolation: "context"`: a throwaway context per fusion worker. */
  private readonly workerContexts = new TempProfiles(MAX_BROWSER_MAX_TABS);
  /** Fusion worker that opened a tab in the shared context (ATO-961). */
  private readonly pageOwners = new WeakMap<Page, string>();
  /**
   * Tab opens run one at a time, so the `maxTabs` check and the new tab
   * are one step: parallel opens cannot slip past the limit together,
   * and a tab already listed by the context is not counted twice while
   * `newPage` is still settling.
   */
  private tabOpens: Promise<unknown> = Promise.resolve();
  private stopWorkerEnd: (() => void) | null = null;
  /** Console and network events of the agent's pages (`browser.debug`, ATO-701). */
  private readonly replaySecretOwners = new Map<string, { secrets: KnownSecret[]; bytes: number }>();
  private replayContextOnly = false;
  private replayClosed = false;
  private replaySecretBytes = 0;
  private replayDownloadAttempts = 0;
  private readonly replaySecretCatalog = () => this.replaySecretOwners.size ? [...knownSecretsFromEnv(), ...this.scenarioReplaySecrets()] : [];
  private readonly debug = new PageDebugLog(Date.now, this.replaySecretCatalog);

  private readonly requestGuards = new BrowserRequestGuard(page => !this.userProfile || this.ownedPages.has(page), () => !this.userProfile);
  private readonly requestBindings = new Map<string, BrowserRequestBinding>();
  private latestRequestBinding: BrowserRequestBinding | undefined;
  async setRequestPolicy(policy: BrowserDomainPolicy, reader: LocalPageReader): Promise<void> {
    const binding = { policy, reader: { sessionId: reader.sessionId, workingDir: reader.workingDir, readRoots: reader.readRoots } }; this.latestRequestBinding = binding;
    this.requestBindings.set(reader.sessionId, binding); this.requestGuards.update(binding);
    while (this.requestBindings.size > 256) this.requestBindings.delete(this.requestBindings.keys().next().value!);
    if (this.context) await this.requestGuards.install(this.context);
  }
  private requestBinding(): BrowserRequestBinding | undefined {
    return this.requestBindings.get(currentBrowserScope()?.sessionId ?? "") ?? this.latestRequestBinding;
  }
  constructor(private readonly options: PlaywrightBackendOptions) {}

  /** Host-only replay never attaches to an externally owned or user browser. */
  scenarioReplayAllowed(): boolean {
    return this.options.connect !== "user-chrome" && !this.options.cdpUrl;
  }

  /** Masking-only RAM ownership lasts while a page may still reflect an input. */
  retainScenarioSecret(value: string): void {
    if (!this.scenarioReplayAllowed() || typeof value !== "string" || value.length > 2000 || value.includes("\0") || Buffer.from(value, "utf8").toString("utf8") !== value) throw new ScenarioReplaySecretLimitError();
    if (!value || this.replaySecretOwners.has(value)) return;
    const forms = new Set([value, encodeURIComponent(value), new URLSearchParams({ v: value }).toString().slice(2)]);
    const catalog = new Set([...forms].flatMap(form => [form, encodeURIComponent(form)]));
    const bytes = [...catalog].reduce((sum, form) => sum + Buffer.byteLength(form), 0);
    if (this.replaySecretOwners.size >= 1024 || this.replaySecretBytes + bytes > 64 * 1024 * 1024) throw new ScenarioReplaySecretLimitError();
    const secrets = [...catalog].map(form => ({ label: "scenario-parameter", value: form, exact: true }));
    this.replaySecretOwners.set(value, { bytes, secrets }); this.replaySecretBytes += bytes;
  }

  scenarioReplaySecrets(): readonly KnownSecret[] { return [...this.replaySecretOwners.values()].flatMap(entry => entry.secrets); }
  scenarioReplayDownloadAttempts(): number { return this.replayDownloadAttempts; }
  /** One logged-out context in the agent browser; closing it never closes the shared browser. */
  async createScenarioReplaySession(signal: AbortSignal): Promise<PlaywrightBackend> {
    if (!this.scenarioReplayAllowed()) throw Error("Scenario replay requires the agent-owned browser.");
    signal.throwIfAborted(); const main = await this.requireContext(); signal.throwIfAborted();
    const context = await requireBrowser(main).newContext({ acceptDownloads: false });
    if (signal.aborted) { await context.close(); signal.throwIfAborted(); }
    const child = new PlaywrightBackend({ ...this.options, profile: "agent", workerIsolation: "tabs", headless: this.launchedHeadless ?? true });
    child.replayContextOnly = true; child.context = context; child.ready = Promise.resolve(); child.launchedHeadless = this.launchedHeadless;
    child.watchDebug(context);
    context.on("page", page => { page.on("download", () => { child.replayDownloadAttempts++; }); });
    return child;
  }

  debugLog(): PageDebugLog {
    return this.debug;
  }

  /** Record the context's console / network events; in the user's Chrome, the agent's tabs only. */
  private watchDebug(context: PwBrowserContext): void {
    try {
      watchPageDebugEvents(context, this.debug, (page) => !this.userProfile || this.ownedPages.has(page));
    } catch {
      // A debug log is a convenience: never fail the attach over it.
    }
  }

  ensureReady(): Promise<void> {
    if (this.finished) return Promise.reject(Error("Browser runtime has shut down."));
    if (this.closing) return this.closing.then(() => this.ensureReady());
    if (this.replayClosed) return Promise.reject(Error("Scenario replay context is closed."));
    if (!this.ready) {
      // A failed start (Chrome not reachable yet) is retried on the next
      // call instead of failing every later call with the same error.
      this.ready = this.restart().catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  private async restart(): Promise<void> {
    // Includes failed CDP attach after a successful spawn. Never clear profile
    // locks or start another instance until the previous owner has drained.
    if (this.spawnedProc) await this.closeSession();
    this.checkRunning();
    await this.initialise();
    this.checkRunning();
  }

  async stopLaunchedBrowser(): Promise<boolean> {
    // Mark an owned launch as closing synchronously. Otherwise a navigation
    // waiting on the same readiness promise could win the offline switch.
    if (!this.spawnedProc && this.ready && this.options.connect !== "user-chrome" && !this.options.cdpUrl) {
      await this.shutdown();
      return true;
    }
    if (!this.spawnedProc && this.ready) await this.ready.catch(() => undefined);
    if (this.spawnedProc === null) return false;
    await this.shutdown();
    return true;
  }

  shutdown(options?: { final?: boolean }): Promise<void> {
    if (options?.final) this.finalStop.abort();
    return this.closing ??= this.closeAfterLaunch().finally(() => {
      this.ready = null;
      this.closing = null;
      if (this.finished && this.spawnedProc instanceof ChromeJob) this.spawnedProc.dispose();
    });
  }

  private async closeAfterLaunch(): Promise<void> {
    const ready = this.ready;
    if (ready) {
      // A regular close can be promoted to final while already waiting.
      const signal = this.finalStop.signal;
      let timer: NodeJS.Timeout | undefined;
      let expire!: () => void;
      const deadline = new Promise<void>(resolve => { expire = resolve; });
      const arm = () => { timer = setTimeout(expire, FINAL_START_GRACE_MS); };
      if (signal.aborted) arm();
      else signal.addEventListener("abort", arm, { once: true });
      try {
        await Promise.race([ready.catch(() => undefined), deadline]);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", arm);
      }
    }
    if (this.pendingBrowser) {
      void this.pendingBrowser.close().catch(() => undefined);
      this.pendingBrowser = null;
    }
    await this.closeSession();
  }

  private async closeSession(): Promise<void> {
    if (this.replayContextOnly) this.replayClosed = true;
    this.stopWorkerEnd?.();
    this.stopWorkerEnd = null;
    await this.tempProfiles.closeAll();
    await this.workerContexts.closeAll();
    if (this.context) {
      const browser = this.context.browser();
      // The user's own Chrome: disconnect only, never close their
      // windows or tabs.
      if (!this.userProfile) await this.context.close().catch(() => undefined);
      // `connectOverCDP` produces a `Browser` handle separate from the
      // context; close it too so Playwright tears down its CDP session.
      if (browser && !this.replayContextOnly) {
        await browser.close().catch(() => undefined);
      }
      this.context = null;
    }
    if (this.spawnedProc) {
      if (this.spawnedUserDataDir) {
        try {
          markChromeProfileCleanExit(this.spawnedUserDataDir);
        } catch {
          // non-fatal: next launch will just show a crash bubble once
        }
      }
      await stopChrome(this.spawnedProc);
      this.spawnedProc = null;
      this.spawnedUserDataDir = null;
    }
    this.ownedPages.clear();
    this.userProfile = false;
    this.launchedHeadless = null;
    this.replaySecretOwners.clear(); this.replaySecretBytes = 0;

  }

  async hasRef(ref: string): Promise<boolean> {
    const page = await this.requireActivePage();
    // `count()` resolves immediately without waiting — it just inspects
    // the current DOM for matching `aria-ref=<ref>` attributes. This is
    // exactly what we need: refs are attributes baked in by the previous
    // `ariaSnapshot` call and evaporate on the next navigation.
    const matched = await page.locator(`aria-ref=${ref}`).count();
    return matched > 0;
  }

  async describeRef(ref: string): Promise<RefDescription | null> {
    const page = await this.requireActivePage();
    const locator = page.locator(`aria-ref=${ref}`);
    if ((await locator.count()) === 0) return null;
    // Short timeout: this is a read before the real action, and the
    // gate treats a failure as "could not inspect" (asks), not as safe.
    const raw = await locator.first().evaluate(describeElementInPage, undefined, {
      timeout: 2_000,
    });
    return toRefDescription(raw, page.url());
  }

  private async scenarioSession<T>(page: Page, signal: AbortSignal | undefined,
    read: (connect: (target: Page | Frame) => Promise<CDPSession>) => Promise<T>): Promise<T> {
    const sessions = new Map<Page | Frame, CDPSession>();
    const detach = () => {
      for (const session of sessions.values()) void Promise.resolve(session.detach()).catch(() => {});
      sessions.clear();
    };
    signal?.addEventListener("abort", detach, { once: true });
    try {
      return await read(async target => {
        signal?.throwIfAborted();
        const existing = sessions.get(target);
        if (existing) return existing;
        const session = await page.context().newCDPSession(target);
        sessions.set(target, session);
        // Even a late attachment belongs to the finally block.
        signal?.throwIfAborted();
        return session;
      });
    } finally {
      signal?.removeEventListener("abort", detach);
      detach();
    }
  }

  private async scenarioFrames(page: Page, connect: (target: Page | Frame) => Promise<CDPSession>, signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.requestGuards.throwIfRefused(page);
    const main = page.mainFrame();
    const expected = new Map<string, Frame>();
    const read = currentScenarioRead();
    if (read?.poll.textOnly && page.frames().length > 1) read.poll.isolatedFrame = true;
    for (const frame of page.frames()) {
      const id = scenarioFrameId(frame, main);
      if (!id || expected.has(id) || expected.size >= 32) return;
      expected.set(id, frame);
    }
    const root = scenarioFrameId(main, main);
    if (!root || expected.get(root) !== main) return;
    const frames = new Map<string, { session: CDPSession; loader: string; url: string }>();
    // Playwright lists parents before children. Each uncovered subtree must
    // have a dedicated target whose root is exactly that Playwright frame.
    for (const [id, frame] of expected) {
      if (frames.has(id)) continue;
      const poll = currentScenarioRead()?.poll;
      if (poll && frame !== main) poll.isolatedFrame = true;
      const session = await connect(frame === main ? page : frame);
      signal?.throwIfAborted();
      const { frameTree } = await session.send("Page.getFrameTree");
      signal?.throwIfAborted();
      if (frameTree.frame.id !== id) return;
      const trees = [frameTree];
      for (const tree of trees) {
        const { id, loaderId, url } = tree.frame;
        if (!loaderId || !expected.has(id) || frames.has(id)) return;
        frames.set(id, { session, loader: loaderId, url: url?.split("#")[0] ?? "" });
        const children = tree.childFrames ?? [];
        if (trees.length + children.length > expected.size) return;
        trees.push(...children);
      }
    }
    const live = page.frames();
    if (live.length !== expected.size || page.mainFrame() !== main) return;
    for (const frame of live) {
      const id = scenarioFrameId(frame, main);
      if (!id || expected.get(id) !== frame) return;
      expected.delete(id);
    }
    const key = JSON.stringify([root, ...Array.from(frames, ([id, value]) => [id, value.loader, value.url])]);
    return { frames, key, root };
  }

  /** A text poll uses the same guarded frame inventory as a state check. */
  async scenarioTextState(expected: string, url: string): Promise<TextState | undefined> {
    return this.scenarioReadOnly(url, async (start, stable) => {
      let state: TextState = "absent";
      for (const [id, { session }] of start.frames) {
        if (!stable()) return;
        const count = await countStaticText(session, id, expected, stable);
        if (!stable() || count === undefined) return;
        if (count > 1 || count && id !== start.root) return "ambiguous";
        if (count) state = "present";
      }
      return state;
    });
  }

  async scenarioValueState(target: ScenarioTarget, expected: string, url: string): Promise<ValueState | undefined> {
    return this.scenarioReadOnly(url, (start, stable) => compareScenarioField(start, target, expected, stable));
  }

  private async scenarioReadOnly<T extends TextState | ValueState>(url: string,
    lookup: (start: NonNullable<Awaited<ReturnType<PlaywrightBackend["scenarioFrames"]>>>, stable: () => boolean) => Promise<T | undefined>) {
    const read = currentScenarioRead();
    if (!this.replayContextOnly || !read?.poll.textOnly || !read.poll.frames) return;
    const { signal, poll } = read;
    const page = await this.requireActivePage();
    const stable = () => {
      signal.throwIfAborted();
      this.requestGuards.throwIfRefused(page);
      return page === poll.page && page.url().split("#")[0] === url.split("#")[0];
    };
    if (!stable()) return;
    return this.scenarioSession<T | undefined>(page, signal, async connect => {
      const start = await this.scenarioFrames(page, connect, signal);
      if (!start || start.key !== poll.frames) return;
      const state = await lookup(start, stable);
      if (!state || state === "ambiguous") return state;
      const end = await this.scenarioFrames(page, connect, signal);
      return stable() && end?.key === start.key ? state : undefined;
    });
  }

  /** Only the main frame provides state. Other frames can veto uniqueness. */
  async scenarioCheckedState(role: string, name: string, url: string, explicit?: string,
    signal = currentScenarioRead()?.signal): Promise<string | undefined> {
    if (!this.replayContextOnly) return;
    const page = await this.requireActivePage();
    const poll = currentScenarioRead()?.poll;
    const stable = () => {
      signal?.throwIfAborted();
      this.requestGuards.throwIfRefused(page);
      return page.url().split("#")[0] === url.split("#")[0];
    };
    if (!stable() || poll && (poll.page !== page || !poll.frames)) return;
    return this.scenarioSession(page, signal, async connect => {
      const start = await this.scenarioFrames(page, connect, signal);
      if (!start || poll && poll.frames !== start.key || !stable()) return;
      if (explicit && start.frames.size === 1) return explicit;
      let state: string | undefined;
      for (const [frameId, { session }] of start.frames) {
        if (!stable()) return;
        const { nodes } = await session.send("Accessibility.getFullAXTree", { frameId });
        if (!stable() || !nodes.length || (nodes[0]?.frameId && nodes[0].frameId !== frameId)) return;
        const matches = nodes.filter(node => (!node.frameId || node.frameId === frameId) &&
          !node.ignored && node.role?.value === role && node.name?.value === name);
        if (frameId === start.root) {
          if (!matches.length) return "missing";
          if (matches.length > 1) return "ambiguous";
          const value = matches[0]!.properties?.find(p => p.name === "checked")?.value.value;
          state = value === "false" ? "unchecked" : value === "true" ? "checked" : value === "mixed" ? "mixed" : undefined;
        } else if (matches.length) return "ambiguous";
      }
      const end = await this.scenarioFrames(page, connect, signal);
      return stable() && end?.key === start.key ? state : undefined;
    });
  }

  async currentUrl(): Promise<string> {
    const page = await this.requireActivePage();
    return page.url();
  }

  async snapshot(options: { depth?: number; full?: boolean } = {}): Promise<AriaSnapshot> {
    const page = await this.requireActivePage();
    this.requestGuards.throwIfRefused(page);
    const read = this.replayContextOnly && currentScenarioRead();
    if (read) {
      read.poll.page = page;
      read.poll.frames = (await this.scenarioSession(page, read.signal,
        connect => this.scenarioFrames(page, connect, read.signal)))?.key;
      read.signal.throwIfAborted();
      if (!read.poll.frames) throw Error("Incomplete frame tree");
      // Run the normal URL/frame read gate without generating a page view,
      // evaluating field collectors or putting page strings into the registry.
      if (read.poll.textOnly) return { url: page.url(), title: "", text: "", refs: [], digest: "",
        frameUrls: page.frames().map(frame => frame.url()) };
    }
    const bodyLocator = page.locator("body");
    const raw = await bodyLocator.ariaSnapshot({
      mode: "ai",
      ...(options.depth !== undefined ? { depth: options.depth } : {}),
    } as never);
    const url = page.url();
    const title = await page.title().catch(() => "");
    const fieldsMasked = redactSecretFieldValues(raw, await collectSecretValues(page));
    const masked = this.replaySecretOwners.size ? maskSecrets(fieldsMasked, this.replaySecretCatalog()) : fieldsMasked;
    const summary = summariseAriaSnapshot(masked, { url, title }, options?.full
      ? { maxLines: Number.MAX_SAFE_INTEGER, maxChars: 0, dropNoise: false } : {});
    return {
      url,
      title,
      text: summary.text,
      digest: summary.digest,
      refs: summary.refs,
      frameUrls: page.frames().map((frame) => frame.url()),
    };
  }

  async navigate(
    input: NavigateInput,
  ): Promise<{ url: string; title: string }> {
    const page = await this.requireActivePage();
    this.requestGuards.resetRefusal(page);
    await this.requestGuards.navigate(page, input.url, () => gotoWithRedirectGuard(page, input.url, {
      waitUntil: input.waitUntil ?? "domcontentloaded",
      timeout: input.timeoutMs ?? 30_000,
    }, input.redirectGuard));
    await this.requestGuards.bind(page, this.requestBinding(), input.redirectGuard !== undefined);
    this.requestGuards.throwIfRefused(page);
    return { url: page.url(), title: await page.title().catch(() => "") };
  }

  async click(input: ClickInput): Promise<{ clickedRef: string }> {
    const page = await this.requireActivePage();
    this.requestGuards.resetRefusal(page);
    const locator = page.locator(`aria-ref=${input.ref}`);
    await locator.click({
      button: input.button ?? "left",
      modifiers: input.modifiers,
    });
    this.requestGuards.throwIfRefused(page);
    return { clickedRef: input.ref };
  }

  async type(input: TypeInput): Promise<{ typedLength: number }> {
    const page = await this.requireActivePage();
    const locator = page.locator(`aria-ref=${input.ref}`);
    if (input.clearFirst) {
      await locator.fill("");
    }
    await locator.fill(input.text);
    if (input.pressEnter) {
      await locator.press("Enter");
    }
    return { typedLength: input.text.length };
  }

  async search(input: SearchInput): Promise<{ url: string }> {
    const url = searchUrlFor(input.engine ?? "google", input.query);
    await this.navigate({ url, ...(input.redirectGuard ? { redirectGuard: input.redirectGuard } : {}) });
    return { url };
  }

  async scroll(input: ScrollInput): Promise<ScrollResult> {
    const page = await this.requireActivePage();
    // The body runs in the page, not in Node — we cast `globalThis` to
    // `any` so tsc (which targets Node libs here) does not demand
    // `dom` in its lib list just for this closure.
    const result = await page.evaluate(
      ({ direction, amount }) => {
        const w = globalThis as unknown as {
          innerHeight: number;
          scrollY: number;
          scrollTo: (opts: { top: number }) => void;
          scrollBy: (opts: { top: number }) => void;
          document: { documentElement: { scrollHeight: number } };
        };
        const vh = w.innerHeight || 800;
        let delta = 0;
        if (direction === "top") {
          w.scrollTo({ top: 0 });
        } else if (direction === "bottom") {
          w.scrollTo({ top: w.document.documentElement.scrollHeight });
        } else {
          if (typeof amount === "number") {
            delta = amount;
          } else if (amount === "half") {
            delta = Math.floor(vh / 2);
          } else {
            delta = vh;
          }
          if (direction === "up") delta = -delta;
          w.scrollBy({ top: delta });
        }
        return {
          scrollY: Math.round(w.scrollY),
          scrollHeight: Math.round(w.document.documentElement.scrollHeight),
          viewportHeight: vh,
        };
      },
      {
        direction: input.direction,
        amount: input.amount ?? "page",
      },
    );
    return result;
  }

  async screenshot(input: ScreenshotInput): Promise<ScreenshotResult> {
    const page = await this.requireActivePage();
    const framesBefore = page.frames().map((frame) => frame.url());
    if (input.ref) {
      const locator = page.locator(`aria-ref=${input.ref}`).first();
      await locator.scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => undefined);
    }
    const metrics = await page.evaluate(readViewportMetricsInPage);
    let rect: CssRect;
    if (input.ref) {
      const box = await page
        .locator(`aria-ref=${input.ref}`)
        .first()
        .boundingBox({ timeout: 2_000 });
      if (!box) throw new Error(`ref '${input.ref}' is not visible on the page`);
      rect = { x: box.x + metrics.pageX, y: box.y + metrics.pageY, width: box.width, height: box.height };
    } else if (input.fullPage) {
      rect = { x: 0, y: 0, width: metrics.scrollWidth, height: metrics.scrollHeight };
    } else {
      rect = { x: metrics.pageX, y: metrics.pageY, width: metrics.viewportWidth, height: metrics.viewportHeight };
    }
    const plan = planShot(rect, metrics.devicePixelRatio, input.maxSide, input.fullPage === true);
    if (!plan) throw new Error(input.ref ? `ref '${input.ref}' has no visible area` : "the page has no visible area");
    const buffer = await capturePlannedJpeg(page, plan, input.quality, input.fullPage === true);
    const framesAfter = page.frames().map((frame) => frame.url());
    return {
      buffer,
      width: plan.width,
      height: plan.height,
      mime: "image/jpeg",
      url: page.url(),
      title: await page.title().catch(() => ""),
      frameUrls: Array.from(new Set([...framesBefore, ...framesAfter])),
      clipped: plan.clipped,
    };
  }

  async startAnnotate(): Promise<AnnotateStartResult> {
    return startAnnotateOnPage(await this.requireActivePage());
  }

  async readAnnotations(input: AnnotateReadInput): Promise<AnnotateReadResult> {
    return readAnnotationsOnPage(await this.requireActivePage(), input);
  }

  async stopAnnotate(): Promise<{ url: string; removed: number }> {
    return stopAnnotateOnPage(await this.requireActivePage());
  }

  async act(input: PageActionInput): Promise<PageActionResult> {
    return runPageAction(await this.requireActivePage(), input);
  }

  async listSiteTools(input: SiteToolsListInput): Promise<SiteToolsListing> {
    return listSiteToolsOnPage(await this.requireActivePage(), input);
  }

  async callSiteTool(input: SiteToolCallInput): Promise<SiteToolCallResult> {
    return callSiteToolOnPage(await this.requireActivePage(), input);
  }

  async renderHtml(input: RenderHtmlInput): Promise<RenderHtmlResult> {
    // The user's own Chrome holds their signed-in sessions: a background
    // read there is reading their account, which only the browser.*
    // tools (with their per-site prompts) may do.
    if (this.options.connect === "user-chrome") {
      throw new Error("renderHtml is not available in the user's own Chrome");
    }
    const context = await this.requireContext();
    const page = await context.newPage();
    this.renderPages.add(page);
    const deadline = Date.now() + Math.max(1_000, input.timeoutMs);
    try {
      await page.goto(input.url, {
        waitUntil: "domcontentloaded",
        timeout: Math.max(1_000, input.timeoutMs),
      });
      await page
        .waitForLoadState("networkidle", {
          timeout: Math.max(0, Math.min(5_000, deadline - Date.now())),
        })
        .catch(() => undefined);
      let html = await page.content();
      // A JavaScript challenge solves itself and reloads the page a few
      // seconds in; poll for that rather than sleeping a fixed time.
      while (input.isStillWalled?.(html) && Date.now() + 1_000 < deadline) {
        await page.waitForTimeout(1_000);
        html = await page.content().catch(() => html);
      }
      return {
        url: page.url(),
        title: await page.title().catch(() => ""),
        html,
        frameUrls: page.frames().map((frame) => frame.url()),
      };
    } finally {
      this.renderPages.delete(page);
      await page.close().catch(() => undefined);
    }
  }

  async tabs(input: TabsInput): Promise<{ tabs: TabInfo[] }> {
    const scope = currentBrowserScope();
    if (input.action === "new" && input.profile !== undefined && scope) {
      if (input.profile === "temp" && this.options.connect === "user-chrome") {
        throw new Error(`browser.tabs(new): ${TEMP_PROFILE_IN_USER_CHROME}`);
      }
      this.tempProfiles.choose(scope.sessionId, input.profile);
    }
    const context = await this.callerContext();
    const pages = this.visiblePages(context);
    switch (input.action) {
      case "list":
        return { tabs: await enumerateTabs(pages) };
      case "new": {
        const page = await this.openTab(context);
        if (input.url) {
          await this.requestGuards.navigate(page, input.url, () => gotoWithRedirectGuard(page, input.url!, undefined, input.redirectGuard, true));
          await this.requestGuards.bind(page, this.requestBinding(), input.redirectGuard !== undefined);
        }
        return { tabs: await enumerateTabs(this.visiblePages(context)) };
      }
      case "switch": {
        if (input.index === undefined) {
          throw new Error("browser.tabs(switch): `index` is required");
        }
        const target = pages[input.index];
        if (!target) {
          throw new Error(
            `browser.tabs(switch): index ${input.index} out of range`,
          );
        }
        await target.bringToFront();
        if (this.userProfile) {
          // Active = last: move it to the end of the agent's tab list.
          this.ownedPages.delete(target);
          this.ownedPages.add(target);
        }
        return { tabs: await enumerateTabs(this.visiblePages(context)) };
      }
      case "close": {
        if (input.index === undefined) {
          throw new Error("browser.tabs(close): `index` is required");
        }
        const target = pages[input.index];
        if (!target) {
          throw new Error(
            `browser.tabs(close): index ${input.index} out of range`,
          );
        }
        await target.close();
        this.ownedPages.delete(target);
        const left = await enumerateTabs(this.visiblePages(context));
        // The last tab of a throwaway profile takes the profile with it.
        if (scope && left.length === 0) await this.tempProfiles.closeIfEmpty(scope.sessionId);
        return { tabs: left };
      }
      default: {
        const exhaustive: never = input.action;
        throw new Error(
          `browser.tabs: unsupported action ${String(exhaustive)}`,
        );
      }
    }
  }

  private async initialise(): Promise<void> {
    this.stopWorkerEnd ??= onBrowserWorkerEnd((workerId) => {
      void this.closeWorkerTabs(workerId);
    });
    if (this.options.connect === "user-chrome") {
      await this.attachUserChrome();
      return;
    }
    const cdpUrl = this.options.cdpUrl ?? (await this.launchOwnChrome());
    this.checkRunning();
    const browser = await this.connectOverCdp(cdpUrl, this.options.launchTimeoutMs);
    this.pendingBrowser = browser;
    try {
      this.checkRunning();
      const context = browser.contexts()[0] ?? (await browser.newContext());
      this.checkRunning();
      await this.requestGuards.install(context);
      this.checkRunning();
      await installSiteToolCapture(context);
      this.checkRunning();
      this.context = context;
      this.watchDebug(context);
    } catch (error) {
      if (this.pendingBrowser === browser) {
        this.pendingBrowser = null;
        await browser.close().catch(() => undefined);
      }
      throw error;
    } finally {
      this.pendingBrowser = null;
    }
  }

  private async connectOverCdp(url: string, timeoutMs: number): Promise<PwBrowser> {
    if (this.options.connectOverCdp) return this.options.connectOverCdp(url, timeoutMs);
    const playwright = await loadPlaywrightCore();
    this.checkRunning();
    return connectUntilShutdown(this.finalStop.signal, () =>
      playwright.chromium.connectOverCDP(url, { timeout: timeoutMs }));
  }

  private findUserChrome(): Promise<UserChromeCdpTarget> {
    if (this.options.findUserChrome) return this.options.findUserChrome();
    return findUserChromeCdpUrl({
      cdpUrl: this.options.cdpUrl ?? null,
      userDataDir: this.options.userChromeDataDir ?? null,
      waitMs: USER_CHROME_CONNECT_TIMEOUT_MS,
      signal: this.finalStop.signal,
      reconnect: this.lostConnection,
      openRemoteDebuggingPage: () => {
        // Once per backend: a retry after the user closed the page
        // should not keep popping it back up.
        if (this.openedRemoteDebugging) return true;
        this.openedRemoteDebugging = true;
        return openRemoteDebuggingPage({
          channel: this.options.channel,
          executablePath: this.options.executablePath ?? null,
        });
      },
    });
  }

  /** `"user-chrome"`: attach to the user's browser and open the agent's own tab lazily. */
  private async attachUserChrome(): Promise<void> {
    const target = await this.findUserChrome();
    this.checkRunning();
    let browser: PwBrowser;
    try {
      browser = await this.connectOverCdp(
        target.cdpUrl,
        Math.max(this.options.launchTimeoutMs, USER_CHROME_CONNECT_TIMEOUT_MS),
      );
    } catch {
      throw new UserChromeNotReadyError(
        `${target.browser} did not answer at ${target.cdpUrl} (it may be closed, or the "Allow remote debugging" dialog was declined)`,
      );
    }
    if (this.finished) {
      await browser.close().catch(() => undefined);
      this.checkRunning();
    }
    const context = browser.contexts()[0];
    if (!context) {
      await browser.close().catch(() => undefined);
      throw new UserChromeNotReadyError(`${target.browser} has no open window`);
    }
    this.userProfile = true;
    this.context = context;
    this.lostConnection = false;
    this.watchDebug(context);
  }

  /** Track a tab the agent opened in the user's Chrome, and its pop-ups. */
  private adopt(page: Page): void {
    if (!this.userProfile) return;
    this.ownedPages.add(page);
    // Only the agent's own tabs record WebMCP tools, never the user's (ATO-521).
    void installSiteToolCapture(page);
    page.on("popup", (popup) => this.adopt(popup));
    page.on("close", () => {
      this.ownedPages.delete(page);
    });
  }

  /**
   * Every tab, or in the user's Chrome only the agent's own; in the shared
   * context only the caller's: a fusion worker's own tabs, or for anyone
   * else the tabs no worker opened (ATO-961).
   */
  private visiblePages(context: PwBrowserContext): Page[] {
    if (context !== this.context) return context.pages();
    const pages = this.userProfile
      ? [...this.ownedPages].filter((page) => !page.isClosed())
      : context.pages().filter((page) => !this.renderPages.has(page));
    const owner = callerWorkerId();
    return pages.filter((page) => this.pageOwners.get(page) === owner);
  }

  /**
   * Open a tab for the caller in `context`, within `browser.maxTabs`. A
   * worker's tab, and the pop-ups it opens, are named after the worker.
   */
  private openTab(context: PwBrowserContext): Promise<Page> {
    const opened = this.tabOpens.then(() => this.openTabNow(context));
    this.tabOpens = opened.catch(() => undefined);
    return opened;
  }

  private async openTabNow(context: PwBrowserContext): Promise<Page> {
    const max = this.options.maxTabs ?? DEFAULT_BROWSER_MAX_TABS;
    const open = this.openTabCount();
    if (open >= max) throw new BrowserTabLimitError(open, max);
    await this.requestGuards.install(context);
    const page = await context.newPage();
    this.adopt(page);
    await this.requestGuards.bind(page, this.requestBinding());
    const owner = callerWorkerId();
    if (owner !== undefined && context === this.context) this.claim(page, owner);
    return page;
  }

  private claim(page: Page, owner: string): void {
    this.pageOwners.set(page, owner);
    page.on("popup", (popup) => this.claim(popup, owner));
  }

  /** Tabs the agent has open: its own (not the user's), throwaway ones, workers'. */
  private openTabCount(): number {
    let count = this.tempProfiles.tabCount() + this.workerContexts.tabCount();
    if (this.context) {
      count += this.userProfile
        ? [...this.ownedPages].filter((page) => !page.isClosed()).length
        : this.context.pages().length;
    }
    return count;
  }

  /** A fusion worker's turn ended: its tabs and context go with it. */
  private async closeWorkerTabs(workerId: string): Promise<void> {
    const pages = this.context?.pages() ?? [];
    await Promise.all(
      pages
        .filter((page) => this.pageOwners.get(page) === workerId)
        .map((page) => page.close().catch(() => undefined)),
    );
    await this.workerContexts.close(workerId);
    await this.tempProfiles.close(workerId);
  }

  /**
   * Spawn a bare-metal Chrome process with clean flags and wait until
   * its CDP endpoint is reachable. Does NOT connect Playwright — the
   * caller does that step so the same code path serves both
   * "spawn + attach" and "attach to user's browser" modes.
   */
  private async launchOwnChrome(): Promise<string> {
    const headless = resolveLaunchHeadless(this.options.headless, currentBrowserScope());
    if (this.options.launchChrome) {
      const cdpUrl = await this.options.launchChrome({ headless });
      this.checkRunning();
      this.launchedHeadless = headless;
      return cdpUrl;
    }
    const executable = findChromeExecutable({
      executablePath: this.options.executablePath ?? null,
      channel: this.options.channel,
    });
    if (!executable) {
      throw new Error(
        "Could not find a Chromium-family browser (Chrome, Edge, Brave, or Chromium). " +
          "Install one, or set ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH to the binary path.",
      );
    }
    // Drop locks left by a previous hard kill / SIGINT so Chromium can
    // re-bind the profile (see clear-stale-chrome-locks.ts + #22).
    clearStaleChromeLocks(this.options.userDataDir);
    decorateChromeProfile(this.options.userDataDir);
    const cdpPort = await pickAvailableLoopbackPort();
    // One identity for this browser and for curl (ATO-969).
    const identity = pinWebIdentityToBrowser(executable);
    const args = buildChromeLaunchArgs({
      cdpPort,
      userDataDir: this.options.userDataDir,
      headless,
      noSandbox: this.options.noSandbox ?? false,
      userAgent: identity.versionKnown ? identity.userAgent : undefined,
      lang: identity.locale,
      offline: isOfflineNetwork(),
    });
    this.checkRunning();
    const running = await spawnChrome({
      executablePath: executable.path,
      args,
      cdpPort,
      userDataDir: this.options.userDataDir,
      readinessTimeoutMs: this.options.launchTimeoutMs,
      signal: this.finalStop.signal,
      onSpawned: proc => { this.spawnedProc = proc; },
      onDrained: proc => { if (this.spawnedProc === proc) this.spawnedProc = null; },
    });
    this.checkRunning();
    this.spawnedUserDataDir = this.options.userDataDir;
    this.launchedHeadless = headless;
    return running.cdpUrl;
  }

  private checkSession(): void {
    this.checkRunning();
    if (this.closing) throw Error("Browser session is closing.");
  }

  private async reconnect(): Promise<void> {
    await this.shutdown();
    // Re-read DevToolsActivePort without opening settings in personal Chrome.
    this.lostConnection = true;
    await this.ensureReady();
  }

  private async requireContext(): Promise<PwBrowserContext> {
    // A peer can start recovery while we await ready. Join only a restart
    // owned by requireContext. An offline shutdown still fences the old launch.
    // Keep this wait out of ensureReady, which recovery itself must call.
    if (!this.relaunching) await this.ensureReady();
    if (!this.relaunching && this.context && isDisconnected(this.context)) {
      this.checkSession();
      this.relaunching = this.reconnect().finally(() => { this.relaunching = null; });
    }
    if (this.relaunching) await this.relaunching;
    this.checkSession();
    if (this.wantsWindowNow()) {
      await this.relaunchWithWindow();
      this.checkSession();
    }
    if (!this.context) {
      throw new Error("browser backend is not initialised");
    }
    return this.context;
  }

  /**
   * The context the calling session browses in: the agent's profile, or
   * its own throwaway one (`browser.profile` / `browser.tabs new profile`).
   */
  private async callerContext(): Promise<PwBrowserContext> {
    const main = await this.requireContext();
    const scope = currentBrowserScope();
    if (!scope) return main;
    if (this.tempProfiles.choiceFor(scope.sessionId, this.options.profile ?? "agent") === "temp") {
      if (this.userProfile) throw new Error(TEMP_PROFILE_IN_USER_CHROME);
      // Workers draw from their own pool, so parallel workers never push
      // each other's profile out.
      const pool = scope.workerOf !== undefined ? this.workerContexts : this.tempProfiles;
      return pool.open(requireBrowser(main), scope.sessionId);
    }
    // A worker's own context where that is cheap: never in the user's
    // Chrome, where the agent stays in the tabs it opened.
    if (scope.workerOf !== undefined && this.options.workerIsolation === "context" && !this.userProfile) {
      return this.workerContexts.open(requireBrowser(main), scope.sessionId);
    }
    return main;
  }

  /**
   * `headless: "auto"`: the Chrome the agent started is headless (a
   * background turn launched it) and a watched turn now needs it.
   */
  private wantsWindowNow(): boolean {
    return (
      this.options.headless === "auto" &&
      this.launchedHeadless === true &&
      currentBrowserScope()?.attended === true
    );
  }

  /**
   * Restart the agent's own Chrome with a window, reopening the pages it
   * had (throwaway profiles are not carried over). A background turn
   * still using the old pages sees them gone and reads the page again.
   * A fusion worker's tab comes back as that worker's, so the chat does
   * not see it and the worker's end still closes it (ATO-961).
   */
  private async relaunchWithWindow(): Promise<void> {
    if (!this.relaunching) {
      this.relaunching = (async () => {
        const reopen = (this.context?.pages() ?? [])
          .filter((page) => /^https?:/i.test(page.url()))
          .map((page) => ({ url: page.url(), owner: this.pageOwners.get(page) }));
        await this.shutdown();
        await this.ensureReady();
        this.checkSession();
        const context = this.context as PwBrowserContext | null;
        if (!context) return;
        for (const { url, owner } of reopen) {
          const page = await context.newPage();
          this.checkSession();
          if (owner !== undefined) this.claim(page, owner);
          await page.goto(url).catch(() => undefined);
        }
      })().finally(() => {
        this.relaunching = null;
      });
    }
    await this.relaunching;
  }

  private async requireActivePage(): Promise<Page> {
    const context = await this.callerContext();
    await this.requestGuards.install(context);
    const pages = this.visiblePages(context);
    const active = pages[pages.length - 1];
    if (active) { await this.requestGuards.bind(active, this.requestBinding()); return active; }
    return this.openTab(context);
  }
}

/** The calling fusion worker's id (its session), else `undefined`. */
function callerWorkerId(): string | undefined {
  const scope = currentBrowserScope();
  return scope?.workerOf !== undefined ? scope.sessionId : undefined;
}

function requireBrowser(context: PwBrowserContext): PwBrowser {
  const browser = context.browser();
  if (!browser) throw new Error("browser backend has no browser to open a separate context in");
  return browser;
}

/** The CDP connection behind `context` is gone (the browser quit). */
function isDisconnected(context: PwBrowserContext): boolean {
  const browser = context.browser();
  return browser !== null && typeof browser.isConnected === "function" && !browser.isConnected();
}

/** Secret field values in every frame; a frame that cannot be read gives none. */
async function collectSecretValues(page: Page): Promise<string[]> {
  const arg = { tokens: [...SECRET_AUTOCOMPLETE_TOKENS], codeHint: ONE_TIME_CODE_HINT };
  const perFrame = await Promise.all(
    page.frames().map((frame) =>
      frame.evaluate(collectSecretFieldValuesInPage, arg).catch(() => [] as string[]),
    ),
  );
  return perFrame.flat();
}

async function enumerateTabs(pages: Page[]): Promise<TabInfo[]> {
  const result: TabInfo[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]!;
    result.push({
      index: i,
      url: page.url(),
      title: await page.title().catch(() => ""),
      active: i === pages.length - 1,
    });
  }
  return result;
}

// Client GUIDs are not Chromium frame IDs. Use only the in-process
// Playwright bridge, failing closed if the pinned implementation changes.
export function scenarioFrameId(frame: Frame, main: Frame): string | undefined {
  const bridge = frame as unknown as { _connection?: { toImpl?: (frame: Frame) => {
    _id?: string; _pendingDocument?: unknown; _firedLifecycleEvents?: Set<string>;
  } } };
  try {
    const impl = bridge._connection?.toImpl?.(frame);
    if (impl && typeof impl._id === "string" && impl._id && typeof impl._firedLifecycleEvents?.has === "function") {
      if (impl._pendingDocument || frame !== main && !impl._firedLifecycleEvents.has("load")) return;
      return impl._id;
    }
  } catch { /* Treat internal API errors like a missing bridge, without exposing their text. */ }
  const read = currentScenarioRead();
  if (read) read.poll.bridgeMissing = true;
}

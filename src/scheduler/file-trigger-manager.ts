import type { FileTriggerConfig } from "../config/file-trigger-config.js";
import type { StructuredLogger } from "../tracing/structured-logger.js";
import { resolveTriggerRoot } from "./file-trigger-guard.js";
import {
  FileTriggerWatcher,
  FILE_TRIGGER_IO_GRACE_MS,
  type FileTriggerClock,
  type FileTriggerFire,
  type FileTriggerFs,
  type FileWatcherFactory,
} from "./file-trigger-watcher.js";
import { settleWithGrace } from "./scheduler-settle.js";

/**
 * The set of file triggers this process runs (ATO-441). Watchers run
 * only while this process leads the scheduler (`setLeader`), so two
 * processes sharing one state dir never both file a task for the same
 * file; leadership loss and shutdown close every watcher.
 *
 * A former leader closes its watchers only on its next scheduler tick,
 * so right after a hand-over both processes watch for a moment
 * (ATO-2508). Each hit therefore asks `confirmLeader` (the lock, read
 * again now). The fire callback receives the shared event key and must
 * claim it atomically with task creation in the task store.
 *
 * `reload` swaps the definitions: removed or changed entries stop, new
 * or changed ones start (if leading). Bootstrap wires the definitions
 * read at startup, so an edit to `fileTriggers` in config.json takes
 * effect on restart, like `webhooks`.
 */
export const MAX_FILE_TRIGGER_WATCHERS = 16;

export interface FileTriggerManagerOptions {
  definitions: Record<string, FileTriggerConfig>;
  factory: FileWatcherFactory;
  fs: FileTriggerFs;
  clock: FileTriggerClock;
  homeDir: string;
  /** Files the task; must not throw (log and drop instead). */
  fire(task: FileTriggerFire, claimKey: string, fileKey: string): void;
  forget?(fileKey: string): void;
  /** Whether this process still leads, asked right before each hit files. */
  confirmLeader?: () => boolean;
  logger?: StructuredLogger;
  maxWatchers?: number;
}

export class FileTriggerManager {
  private definitions: Record<string, FileTriggerConfig>;
  private readonly watchers = new Map<string, { watcher: FileTriggerWatcher; key: string }>();
  private leading = false;
  private chain: Promise<void> = Promise.resolve();
  private creationController = new AbortController();
  private retryPending = false;
  // A timed-out stat/open can still occupy a native worker. Allow one retry
  // alongside it, but never accumulate more work on the same stalled root.
  private readonly pendingOpens = new Map<string, number>();

  constructor(private readonly options: FileTriggerManagerOptions) {
    this.definitions = { ...options.definitions };
  }

  /** Names of the watchers running now. */
  activeNames(): string[] {
    return [...this.watchers.entries()]
      .filter(([, entry]) => !entry.watcher.isStopped)
      .map(([name]) => name);
  }

  /** The running watcher for `name`, for tests and diagnostics. */
  watcher(name: string): FileTriggerWatcher | undefined {
    return this.watchers.get(name)?.watcher;
  }

  setLeader(leading: boolean): Promise<void> {
    // Cancel outside the queue: loss/stop must interrupt a suspended create.
    if (!leading) this.creationController.abort();
    else if (this.creationController.signal.aborted) this.creationController = new AbortController();
    const signal = this.creationController.signal;
    return this.serialize(async () => {
      if (leading === this.leading) return;
      this.leading = leading;
      if (leading) await this.sync(signal);
      else await this.stopAll(true);
    });
  }

  /** Retry timed-out creations on the next leading scheduler tick, once. */
  retry(): Promise<void> {
    if (!this.leading || !this.retryPending) return Promise.resolve();
    this.retryPending = false;
    const signal = this.creationController.signal;
    return this.serialize(async () => {
      if (this.leading) await this.sync(signal);
    });
  }

  reload(definitions: Record<string, FileTriggerConfig>): Promise<void> {
    return this.serialize(async () => {
      this.definitions = { ...definitions };
      if (this.leading) await this.sync(this.creationController.signal);
    });
  }

  stop(): Promise<void> {
    this.creationController.abort();
    return this.serialize(async () => {
      this.leading = false;
      await this.stopAll();
    });
  }

  private serialize(job: () => Promise<void>): Promise<void> {
    const next = this.chain.then(job);
    this.chain = next.catch((err: unknown) => {
      this.options.logger?.warn("file triggers: update failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return this.chain;
  }

  private async stopAll(deliverPending = false): Promise<void> {
    const running = [...this.watchers.values()];
    this.watchers.clear();
    await Promise.all(running.map(({ watcher }) => watcher.stop(deliverPending)));
  }

  private async sync(signal: AbortSignal): Promise<void> {
    const wanted = new Map<string, string>();
    for (const [name, cfg] of Object.entries(this.definitions)) {
      if (cfg.enabled) wanted.set(name, JSON.stringify(cfg));
    }
    const stopping: Promise<void>[] = [];
    for (const [name, entry] of [...this.watchers.entries()]) {
      if (wanted.get(name) !== entry.key) {
        this.watchers.delete(name);
        stopping.push(entry.watcher.stop());
      }
    }
    await Promise.all(stopping);
    const max = this.options.maxWatchers ?? MAX_FILE_TRIGGER_WATCHERS;
    for (const [name, key] of wanted) {
      if (signal.aborted) break;
      if (this.watchers.has(name)) continue;
      if (this.watchers.size >= max) {
        this.options.logger?.warn("file trigger not started: too many file triggers", {
          trigger: name,
          max,
        });
        continue;
      }
      const cfg = this.definitions[name];
      if (cfg === undefined) continue;
      const watcher = await this.create(name, cfg, signal);
      if (watcher) this.watchers.set(name, { watcher, key });
    }
  }

  private async create(name: string, cfg: FileTriggerConfig, signal: AbortSignal): Promise<FileTriggerWatcher | null> {
    const root = resolveTriggerRoot(cfg.path, this.options.homeDir);
    if (!root.ok) {
      this.options.logger?.warn("file trigger refused", { trigger: name, path: cfg.path, reason: root.reason });
      return null;
    }
    const pending = this.pendingOpens.get(root.path) ?? 0;
    if (pending >= 2) {
      this.retryPending = true;
      return null;
    }
    this.pendingOpens.set(root.path, pending + 1);
    let watcher: FileTriggerWatcher | null = null;
    let result: FileTriggerWatcher | null = null;
    let finished = false;
    let abandoned = false;
    const stopOpening = () => { void watcher?.stop(); };
    let cancel!: () => void;
    const cancelled = new Promise<void>(resolve => { cancel = resolve; });
    signal.addEventListener("abort", cancel, { once: true });
    const opening = (async () => {
      const st = await this.options.fs.stat(root.path);
      if (abandoned || signal.aborted) return;
      if (!st) {
        this.options.logger?.warn("file trigger not started: path does not exist", {
          trigger: name,
          path: root.path,
        });
        return;
      }
      watcher = new FileTriggerWatcher({
        name,
        config: cfg,
        root: root.path,
        rootIsFile: st.isFile,
        factory: this.options.factory,
        fs: this.options.fs,
        clock: this.options.clock,
        fire: (task, claimKey, fileKey) => this.fireIfOwner(task, claimKey, fileKey),
        ...(this.options.forget ? { forget: this.options.forget } : {}),
        ...(this.options.logger ? { logger: this.options.logger } : {}),
      });
      await watcher.start();
      if (abandoned || signal.aborted || watcher.isStopped) return;
      this.options.logger?.info("file trigger watching", { trigger: name, path: root.path });
      result = watcher;
    })().catch((err: unknown) => {
      stopOpening();
      if (abandoned || signal.aborted) return;
      this.options.logger?.warn("file trigger not started: opening failed", {
        trigger: name,
        error: err instanceof Error ? err.message : String(err),
      });
    }).finally(() => {
      finished = true;
      const remaining = this.pendingOpens.get(root.path)! - 1;
      if (remaining === 0) this.pendingOpens.delete(root.path);
      else this.pendingOpens.set(root.path, remaining);
    });
    try {
      await settleWithGrace(Promise.race([opening, cancelled]), FILE_TRIGGER_IO_GRACE_MS);
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    if (!finished || signal.aborted) {
      abandoned = true;
      stopOpening();
      if (!signal.aborted) {
        this.retryPending = true;
        this.options.logger?.warn("file trigger not started: create grace expired; retrying next tick", {
          trigger: name, path: root.path, graceMs: FILE_TRIGGER_IO_GRACE_MS,
        });
      }
      return null;
    }
    return result;
  }

  private fireIfOwner(task: FileTriggerFire, claimKey: string, fileKey: string): void {
    // Watchers stop intake on loss; their already-delivered events still claim.
    this.options.fire(task, claimKey, fileKey);
    // A delivered event belongs to its durable claim, even after lock handover.
    // Observe lost leadership only after committing; the next watcher ignores
    // files in its initial scan and cannot replace this debounced delivery.
    this.options.confirmLeader?.();
  }
}

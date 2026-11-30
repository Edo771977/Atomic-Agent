/** Cold PowerShell needs room for two full ten-second identity snapshots. */
export const DEFAULT_STOP_IDENTITY_TIMEOUT_MS = 25_000;

/** One deadline shared by identity reads, retries and stop diagnostics. */
export function remainingStopMs(deadlineMs: number | undefined, ceiling = 10_000): number {
  return deadlineMs === undefined ? ceiling : Math.max(0, Math.min(ceiling, deadlineMs - Date.now()));
}

/** A stalled injected/OS reader cannot extend the operation's deadline. */
export async function withinStopDeadline<T>(read: () => Promise<T>, deadlineMs: number | undefined, fallback: T): Promise<T> {
  if (deadlineMs === undefined) return read();
  const remaining = remainingStopMs(deadlineMs);
  if (remaining <= 0) return fallback;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([read(), new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), remaining); })]);
  } finally { if (timer) clearTimeout(timer); }
}

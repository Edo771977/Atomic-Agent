/** Request-local observation: no provider timestamp, persistence or process-global state. */
export class CompletionBoundary {
  private readonly captures: Array<() => void> = [];

  observe(clock: () => number): () => number | undefined {
    let endedAt: number | undefined;
    this.captures.push(() => { endedAt = clock(); });
    return () => endedAt;
  }

  complete(): void {
    for (const capture of this.captures.splice(0)) {
      try { capture(); } catch { /* Timing cannot prevent another observer or accounting. */ }
    }
  }
}

const boundaryKey = Symbol("internal completion boundary");
type BoundaryEvent = { [boundaryKey]?: CompletionBoundary };

/** A private, non-enumerable capability: JSON/trace/presenter payloads are unchanged. */
export function attachCompletionBoundary<T extends object>(event: T, boundary: CompletionBoundary): T {
  Object.defineProperty(event, boundaryKey, { value: boundary });
  return event;
}

export function observeCompletionBoundary(event: object, clock: () => number): (() => number | undefined) | undefined {
  return (event as BoundaryEvent)[boundaryKey]?.observe(clock);
}

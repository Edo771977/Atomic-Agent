export type Launch = { binary: string; lockedPaths?: string[]; args: string[]; env: Record<string, string> };
export type Child = { pid: number; alive(): boolean; memory(): boolean; ready(): void; stop(): Promise<void> };

export function startupOutput() {
  let tail = "";
  let failed = false;
  let active = true;
  return {
    add(chunk: Buffer) {
      if (!active) return;
      tail = (tail + chunk.toString("ascii")).slice(-8192);
      if (/out of memory|cudaMalloc failed|failed to allocate.*(?:CUDA|device)|CUDA.*failed to allocate/i.test(tail)) failed = true;
    },
    memory: () => failed,
    ready() { active = false; tail = ""; },
  };
}

/** Fixture-only projection. Never return error text, paths or process identifiers. */
export function registryFailureLabels(error: unknown, table: ReadonlyMap<number, { pid: number; ppid: number }> | undefined, pid: number, platform: string): string[] {
  const labels = ["registry-indeterminate"];
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause !== undefined) {
    const known = cause instanceof Error && cause.message === "Tool runner Job identity is indeterminate";
    labels.push(known ? "cause-job-identity" : "cause-other");
  }
  if (!table) return [...labels, "ancestry-unavailable"];
  let current = table.get(pid);
  if (!current) return [...labels, "ancestry-caller-missing"];
  const seen = new Set<number>();
  for (let depth = 0; depth < 128; depth++) {
    if (seen.has(current.pid)) return [...labels, "ancestry-cycle"];
    seen.add(current.pid);
    const parent = table.get(current.ppid);
    if (platform === "win32" && current.ppid === 0 && parent?.pid === 0 && parent.ppid === 0) {
      return [...labels, "ancestry-ended"];
    }
    if (!parent) return [...labels, "ancestry-parent-missing"];
    current = parent;
  }
  return [...labels, "ancestry-depth"];
}

/** One warning format shared by explicit stops and port reclaim. */
export function engineStopWarning(port: number | null, pid: number, reason: string, manualCommand = true, holdsPort = true): string {
  const where = holdsPort ? `pid ${pid} still holds port ${port ?? "unknown"}` : `pid ${pid} was not stopped; no confirmed listener with that PID on configured port ${port ?? "unknown"}`;
  if (!manualCommand) return `${reason}; ${where}; ${holdsPort ? "free that port in its owning app or choose another port" : "inspect the recorded process before retrying"}`;
  const command = process.platform === "win32" ? `taskkill /PID ${pid}` : `kill -TERM ${pid}`;
  return `${reason}; ${where}; inspect it and stop it manually with: ${command}`;
}

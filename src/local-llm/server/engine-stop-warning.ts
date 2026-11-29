/** One warning format shared by explicit stops and port reclaim. */
export function engineStopWarning(port: number | null, pid: number, reason: string, manualCommand = true): string {
  if (!manualCommand) return `${reason}; pid ${pid} still holds port ${port ?? "unknown"}; free that port in its owning app or choose another port`;
  const command = process.platform === "win32" ? `taskkill /PID ${pid}` : `kill -TERM ${pid}`;
  return `${reason}; pid ${pid} still holds port ${port ?? "unknown"}; inspect it and stop it manually with: ${command}`;
}

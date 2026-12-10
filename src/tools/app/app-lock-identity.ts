/** Host-only lock ownership metadata; unknown host/boot never permits a PID inference. */
import { hostname, tmpdir } from "node:os";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
export interface AppLockIdentity { host: string; bootId: string | null; unavailableReason?: "native identity probe wrote to stderr" | "native identity probe failed" }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function appLockProbeEnvironment(): NodeJS.ProcessEnv {
  if (process.platform !== "win32") return { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LC_ALL: "C" };
  const system = process.env.SystemRoot ?? "C:\\Windows";
  return { SystemRoot: system, WINDIR: system, PATH: join(system, "System32"), TEMP: tmpdir(), TMP: tmpdir(),
    PSModulePath: join(system, "System32", "WindowsPowerShell", "v1.0", "Modules") };
}

export async function readAppLockIdentity(sources: { platform?: NodeJS.Platform; readFile?: (path: string) => Promise<string>; probe?: (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }> } = {}): Promise<AppLockIdentity> {
  const platform = sources.platform ?? process.platform, readIdentityFile = sources.readFile ?? ((path: string) => readFile(path, "utf8"));
  const label = hostname().slice(0, 200) || "host"; let machineId = "", bootId: string | null = null;
  let unavailableReason: AppLockIdentity["unavailableReason"];
  const probe = async (file: string, args: string[]) => {
    const result = sources.probe ? await sources.probe(file, args) : await promisify(execFile)(file, args, { timeout: 5000, maxBuffer: 65536, windowsHide: true, env: appLockProbeEnvironment() });
    if (result.stderr.trim()) { unavailableReason = "native identity probe wrote to stderr"; throw Error("App lock identity unavailable."); } return result.stdout.trim();
  };
  try {
    if (platform === "linux") {
      const [boot, machine] = await Promise.all([readIdentityFile("/proc/sys/kernel/random/boot_id"), readIdentityFile("/etc/machine-id")]);
      if (uuid.test(boot.trim()) && /^[a-f0-9]{32}$/i.test(machine.trim())) { machineId = machine.trim(); bootId = boot.trim(); }
    } else if (platform === "darwin") {
      const boot = /^\{ sec = (\d+), usec = (\d+) \}/.exec(await probe("/usr/sbin/sysctl", ["-n", "kern.boottime"]));
      const machine = /"IOPlatformUUID"\s*=\s*"([a-f0-9-]+)"/i.exec(await probe("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"]));
      if (boot && machine && uuid.test(machine[1]!)) { machineId = machine[1]!; bootId = `${boot[1]}:${boot[2]}`; }
    } else if (platform === "win32") {
      const file = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const script = "$ErrorActionPreference='Stop'; @{bootId=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o');machineId=(Get-ItemPropertyValue 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid)} | ConvertTo-Json -Compress";
      const value = JSON.parse(await probe(file, ["-NoProfile", "-NonInteractive", "-Command", script])) as Record<string, unknown>;
      if (typeof value.machineId === "string" && uuid.test(value.machineId) && typeof value.bootId === "string" && /^\d{4}-\d\d-\d\dT[0-9:.]+Z$/.test(value.bootId)) {
        machineId = value.machineId; bootId = value.bootId;
      }
    }
  } catch { unavailableReason ??= "native identity probe failed"; /* Unknown provenance still requires a person. */ }
  return Object.freeze({ host: machineId ? `${label}/${machineId.toLowerCase()}` : label, bootId, ...(unavailableReason ? { unavailableReason } : {}) });
}

/** Hostnames are display labels; only a native machine ID participates in equality. */
export function appLockProvenance(host: unknown, boot: unknown, current: AppLockIdentity, platform: NodeJS.Platform = process.platform): "same-boot" | "prior-linux-boot" | "foreign-host" | "unknown" {
  const machine = (value: unknown) => typeof value === "string" && value.length <= 255 ? /\/([a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(value)?.[1]?.toLowerCase() : undefined;
  const saved = machine(host), live = machine(current.host);
  if (!saved || !live) return "unknown";
  if (saved !== live) return "foreign-host";
  if (typeof boot !== "string" || !boot || !current.bootId) return "unknown";
  if (boot === current.bootId) return "same-boot";
  return platform === "linux" && uuid.test(boot) && uuid.test(current.bootId) ? "prior-linux-boot" : "unknown";
}

/** Host-only lock ownership metadata; unknown host/boot never permits a PID inference. */
import { hostname, tmpdir } from "node:os";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
export interface AppLockIdentity { host: string; bootId: string | null }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function appLockProbeEnvironment(): NodeJS.ProcessEnv {
  if (process.platform !== "win32") return { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LC_ALL: "C" };
  const system = process.env.SystemRoot ?? "C:\\Windows";
  return { SystemRoot: system, WINDIR: system, PATH: join(system, "System32"), TEMP: tmpdir(), TMP: tmpdir(),
    PSModulePath: join(system, "System32", "WindowsPowerShell", "v1.0", "Modules") };
}

export async function readAppLockIdentity(): Promise<AppLockIdentity> {
  const label = hostname(); let machineId = "", bootId: string | null = null;
  const probe = async (file: string, args: string[]) => {
    const result = await promisify(execFile)(file, args, { timeout: 5000, maxBuffer: 65536, windowsHide: true, env: appLockProbeEnvironment() });
    if (result.stderr.trim()) throw Error("App lock identity unavailable."); return result.stdout.trim();
  };
  try {
    if (process.platform === "linux") {
      const [boot, machine] = await Promise.all([readFile("/proc/sys/kernel/random/boot_id", "utf8"), readFile("/etc/machine-id", "utf8")]);
      if (uuid.test(boot.trim()) && /^[a-f0-9]{32}$/i.test(machine.trim())) { machineId = machine.trim(); bootId = boot.trim(); }
    } else if (process.platform === "darwin") {
      const boot = /^\{ sec = (\d+), usec = (\d+) \}/.exec(await probe("/usr/sbin/sysctl", ["-n", "kern.boottime"]));
      const machine = /"IOPlatformUUID"\s*=\s*"([a-f0-9-]+)"/i.exec(await probe("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"]));
      if (boot && machine && uuid.test(machine[1]!)) { machineId = machine[1]!; bootId = `${boot[1]}:${boot[2]}`; }
    } else if (process.platform === "win32") {
      const file = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const script = "$ErrorActionPreference='Stop'; @{bootId=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o');machineId=(Get-ItemPropertyValue 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid)} | ConvertTo-Json -Compress";
      const value = JSON.parse(await probe(file, ["-NoProfile", "-NonInteractive", "-Command", script])) as Record<string, unknown>;
      if (typeof value.machineId === "string" && uuid.test(value.machineId) && typeof value.bootId === "string" && /^\d{4}-\d\d-\d\dT[0-9:.]+Z$/.test(value.bootId)) {
        machineId = value.machineId; bootId = value.bootId;
      }
    }
  } catch { /* Unknown provenance retains interrupted locks without guessing. */ }
  return Object.freeze({ host: machineId ? `${label}/${machineId.toLowerCase()}` : label, bootId });
}

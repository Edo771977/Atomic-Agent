import { afterEach, expect, it, vi } from "vitest";
import { powershellPath, runWindowsProbe, WINDOWS_JOB_API } from "./tool-windows-job.js";
import { WINDOWS_JSON_API } from "./tool-windows-json.js";
import { WINDOWS_PROCESS_API } from "./tool-process-identity.js";
afterEach(() => vi.unstubAllEnvs());
it.skipIf(process.platform !== "win32").each([
  "20261201123045.123456+060",
  "20261201060045.123456-330",
  "20261201113045.123456+000",
  "20261201171545.123456+345",
])("converts original DMTF offset and microseconds without the host timezone: %s", value => {
  const expected = (BigInt(Date.UTC(2026, 11, 1, 11, 30, 45, 123)) * 10000n + 116444736000000000n + 4560n).toString();
  expect(runWindowsProbe(`$ErrorActionPreference='Stop'\n$PSModuleAutoLoadingPreference='None'\n${WINDOWS_PROCESS_API}\nConvert-AtomicDmtfStartTime '${value}'`).trim()).toBe(expected);
});
it("cannot select the identity probe by poisoning the child's SystemRoot or PATH", () => {
  vi.stubEnv("SystemRoot", "C:\\workspace\\forged-windows"); vi.stubEnv("windir", "C:\\workspace\\forged-windows");
  vi.stubEnv("PATH", "C:\\workspace");
  expect(powershellPath().replace(/\\/g, "/")).toBe("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe");
});
it.skipIf(process.platform !== "win32")("preserves Unicode, exact entry points, last-error and a native NULL cwd in emitted PInvoke", () => {
  const metadata = JSON.parse(runWindowsProbe(`$PSModuleAutoLoadingPreference='None'
${WINDOWS_JOB_API}
${WINDOWS_JSON_API}
$method=[AtomicToolJob].GetMethod('CreateProcessW')
$attribute=$method.GetCustomAttributes([Runtime.InteropServices.DllImportAttribute],$false)[0]
$atomicJson.Serialize(@{unicode=($attribute.CharSet -eq [Runtime.InteropServices.CharSet]::Unicode);exact=$attribute.ExactSpelling;lastError=$attribute.SetLastError;entry=$attribute.EntryPoint;cwd=$method.GetParameters()[7].ParameterType.FullName})`));
  expect(metadata).toEqual({ unicode: true, exact: true, lastError: true, entry: "CreateProcessW", cwd: "System.IntPtr" });
});
it.skipIf(process.platform !== "win32")("refuses an already existing job and preserves its first owner handle", () => {
  const result = runWindowsProbe(`$PSModuleAutoLoadingPreference='None'
${WINDOWS_JOB_API}
${WINDOWS_JSON_API}
$name='Local\\atag-'+[Guid]::NewGuid().ToString('N')
$first=New-AtomicToolJob $name
try {
  $refused=$false
  try { $second=New-AtomicToolJob $name; [void][AtomicToolJob]::CloseHandle($second) } catch { $refused=$_.Exception.Message -like '*already exists*' }
  $atomicJson.Serialize(@{refused=$refused;active=(Get-AtomicToolJobActive $first);operator=(Test-AtomicToolJob $PID $name)})
} finally { [void][AtomicToolJob]::CloseHandle($first) }`);
  expect(JSON.parse(result)).toEqual({ refused: true, active: 0, operator: false });
});
it.skipIf(process.platform !== "win32")("matches native owner creation identity to Win32_Process DMTF without WMI in the writer", () => {
  const result = runWindowsProbe(`$PSModuleAutoLoadingPreference='None'
${WINDOWS_JOB_API}
${WINDOWS_JSON_API}
${WINDOWS_PROCESS_API}
$native=Get-AtomicToolStartTime
$reference=$null
foreach($entry in (Get-AtomicProcessTable)) { if($entry.pid -eq $PID) { $reference=$entry.startTime; break } }
$atomicJson.Serialize(@{native=$native;cim=$reference})`);
  const identity = JSON.parse(result);
  expect(identity.native).toMatch(/^\d+0$/);
  expect(identity.native).toBe(identity.cim);
});

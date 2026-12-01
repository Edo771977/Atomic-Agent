import { afterEach, expect, it, vi } from "vitest";
import { powershellPath, runWindowsProbe, WINDOWS_JOB_API } from "./tool-windows-job.js";
afterEach(() => vi.unstubAllEnvs());
it("cannot select the identity probe by poisoning the child's SystemRoot or PATH", () => {
  vi.stubEnv("SystemRoot", "C:\\workspace\\forged-windows"); vi.stubEnv("windir", "C:\\workspace\\forged-windows");
  vi.stubEnv("PATH", "C:\\workspace");
  expect(powershellPath().replace(/\\/g, "/")).toBe("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe");
});
it.skipIf(process.platform !== "win32")("preserves Unicode, exact entry points, last-error and a native NULL cwd in emitted PInvoke", () => {
  const metadata = JSON.parse(runWindowsProbe(`${WINDOWS_JOB_API}
$method=[AtomicToolJob].GetMethod('CreateProcessW')
$attribute=$method.GetCustomAttributes([Runtime.InteropServices.DllImportAttribute],$false)[0]
@{unicode=($attribute.CharSet -eq [Runtime.InteropServices.CharSet]::Unicode);exact=$attribute.ExactSpelling;lastError=$attribute.SetLastError;entry=$attribute.EntryPoint;cwd=$method.GetParameters()[7].ParameterType.FullName} | ConvertTo-Json -Compress`));
  expect(metadata).toEqual({ unicode: true, exact: true, lastError: true, entry: "CreateProcessW", cwd: "System.IntPtr" });
});
it.skipIf(process.platform !== "win32")("refuses an already existing job and preserves its first owner handle", () => {
  const result = runWindowsProbe(`${WINDOWS_JOB_API}
$name='Local\\atag-'+[Guid]::NewGuid().ToString('N')
$first=New-AtomicToolJob $name
try {
  $refused=$false
  try { $second=New-AtomicToolJob $name; [void][AtomicToolJob]::CloseHandle($second) } catch { $refused=$_.Exception.Message -like '*already exists*' }
  @{refused=$refused;active=(Get-AtomicToolJobActive $first);operator=(Test-AtomicToolJob $PID $name)} | ConvertTo-Json -Compress
} finally { [void][AtomicToolJob]::CloseHandle($first) }`);
  expect(JSON.parse(result)).toEqual({ refused: true, active: 0, operator: false });
});
it.skipIf(process.platform !== "win32")("matches native owner creation identity to CIM without a WMI query in the writer", () => {
  const result = runWindowsProbe(`${WINDOWS_JOB_API}
$native=Get-AtomicToolStartTime
$cim=(Get-CimInstance Win32_Process -Filter "ProcessId=$PID").CreationDate.ToFileTimeUtc().ToString()
@{native=$native;cim=$cim} | ConvertTo-Json -Compress`);
  const identity = JSON.parse(result);
  expect(identity.native).toMatch(/^\d+0$/);
  expect(identity.native).toBe(identity.cim);
});

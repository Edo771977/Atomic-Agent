import { expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { WINDOWS_UIA_SCRIPT, windowsUiaExecutable, windowsUiaEnvironment } from "./screen-windows-uia.js";
// Simulated UIA tree evaluated by the fixed projection body. Not native UIA proof.
it.runIf(process.platform === "win32").each(["sensitive", "elements", "depth", "value", "envelope", "visited"])("projects bounded inert UIA tree: %s", mode => {
  const prefix = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
$t=ConvertFrom-Json ([Console]::In.ReadToEnd()); $before='fixed'
function Identity { return 'fixed' }
function Node($name,$password,$value) {
  $current=[pscustomobject]@{ProcessId=12345;IsPassword=$password;Name=$name;AutomationId='';IsOffscreen=$false;BoundingRectangle=[pscustomobject]@{X=1;Y=1;Width=100;Height=20};ControlType=[pscustomobject]@{ProgrammaticName='Edit'};IsEnabled=$true}
  if ($password) { $current.PSObject.Properties.Remove('Name'); $current | Add-Member ScriptProperty Name { throw 'Password name must never be read' } }
  $n=[pscustomobject]@{Current=$current;Value=$value;Children=@();Next=$null}
  $n | Add-Member ScriptMethod TryGetCurrentPattern { param($pattern,$output) if ($this.Value -eq 'must-not-read') { throw 'Sensitive value must never be read' }; $output.Value=[pscustomobject]@{Current=[pscustomobject]@{Value=$this.Value}}; return $true }
  return $n
}
$fixtureRoot=Node 'Ordinary window' $false ''
$a=Node 'City' $false 'Città'; $b=Node 'opaque password' $true 'must-not-read'; $c=Node 'API token' $false 'must-not-read'
$a.Next=$b; $b.Next=$c; $fixtureRoot.Children=@($a,$b,$c)
if ($t.fixtureMode -in @('elements','envelope')) {
  $children=@(); $previous=$null
  for($i=0;$i -lt 201;$i++) { $n=Node ('Ordinary '+$i) $false ('x'*1024); if($previous) {$previous.Next=$n}; $children+=@($n); $previous=$n }
  $fixtureRoot.Children=$children
}
if ($t.fixtureMode -eq 'depth') { $previous=$fixtureRoot; for($i=0;$i -lt 20;$i++) { $n=Node 'Ordinary child' $false ''; $previous.Children=@($n); $previous=$n } }
if ($t.fixtureMode -eq 'value') { $a.Value='x'*1025 }
if ($t.fixtureMode -eq 'visited') { $fixtureRoot.Current.IsOffscreen=$true; $fixtureRoot.Children=@($fixtureRoot); $fixtureRoot.Next=$fixtureRoot }
if ($t.fixtureMode -eq 'elements') { foreach($n in $fixtureRoot.Children) { $n.Value='' } }
$fixtureWalker=[pscustomobject]@{}
$fixtureWalker | Add-Member ScriptMethod GetFirstChild { param($n) if ($n.Children.Count) {return $n.Children[0]}; return $null }
$fixtureWalker | Add-Member ScriptMethod GetNextSibling { param($n) return $n.Next }
`;
  const body = WINDOWS_UIA_SCRIPT.slice(WINDOWS_UIA_SCRIPT.indexOf("  $owner=@{"), WINDOWS_UIA_SCRIPT.indexOf("\n} catch"))
    .replace("$window=[Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$t.window)", "$window=$fixtureRoot")
    .replace("$walker=[Windows.Automation.TreeWalker]::RawViewWalker", "$walker=$fixtureWalker")
    .replace("[Console]::Out.Write($json)", "[Console]::Out.Write((ConvertTo-Json -Depth 24 -Compress @{payload=(ConvertFrom-Json $json);visited=$visited}))");
  const raw = execFileSync(windowsUiaExecutable(), ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(prefix + body, "utf16le").toString("base64")],
    { input: JSON.stringify({ sessionId: "fixture", appId: "ordinary", generation: "one", pid: 12345, window: 123456, fixtureMode: mode }), env: windowsUiaEnvironment(), encoding: "utf8", timeout: 10000, maxBuffer: 65536, windowsHide: true });
  const observation = JSON.parse(raw), value = observation.payload;
  expect(Buffer.byteLength(JSON.stringify(value))).toBeLessThanOrEqual(65536);
  expect(value.snapshot.elements.length).toBeLessThanOrEqual(200); expect(observation.visited).toBeLessThanOrEqual(2000);
  expect(value.snapshot.elements.every((e: { path: number[] }) => e.path.length <= 14)).toBe(true);
  if (mode === "sensitive") { expect(value.snapshot.elements.map((e: { name: string }) => e.name)).toEqual(["Ordinary window", "City"]); expect(value.snapshot.elements[1].value).toBe("Città"); }
  else expect(value.truncated).toBe(true);
  if (mode === "elements") expect(value.snapshot.elements).toHaveLength(200);
  if (mode === "depth") expect(Math.max(...value.snapshot.elements.map((e: { path: number[] }) => e.path.length))).toBe(14);
  if (mode === "value") expect(value.snapshot.elements.find((e: { name: string }) => e.name === "City").value).toBeUndefined();
  if (mode === "visited") expect(observation.visited).toBe(2000);
  expect(raw).not.toContain("must-not-read");
});

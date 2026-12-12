/** Fixed, host-only single-action helper. No text/key/coordinate input. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { linuxScreenEnvironment } from "./screen-linux-atspi.js";
// Only matching uses this projection; original names/hashes remain identity inputs.
const labelTerms = "password|passphrase|secret|token|(?:api|access|private)[ _-]?key|one.?time|card.?number|cvc|cvv|pin|passwort|mot[ _-]+de[ _-]+passe|пароль|contraseña|contrasena|senha|chiave[ _-]+api";
const confusables: Readonly<Record<string, string>> = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ԝ": "w" };
const sensitiveLabel = new RegExp("(?:^|[^\\p{L}\\p{N}_])(?:" + labelTerms + ")(?=$|[^\\p{L}\\p{N}_])", "iu");
export function linuxControlSensitiveLabel(name: string): boolean {
  const normalized = name.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase();
  const skeleton = Array.from(normalized, c => confusables[c] ?? c).join("");
  return sensitiveLabel.test(normalized) || sensitiveLabel.test(skeleton);
}
export const ATSPI_CONTROL_SCRIPT = String.raw`
import json,sys,re,hashlib,os,unicodedata
import gi
gi.require_version("Atspi","2.0")
from gi.repository import Atspi
t=json.loads(sys.argv[1])
def refused(): raise RuntimeError("Ask the human to select an ordinary button and retry")
def process_key():
    root="/proc/"+str(t["pid"]); info=os.stat(root)
    if info.st_uid!=os.getuid(): refused()
    with open(root+"/stat") as f: fields=f.read().rsplit(")",1)[1].split()
    if fields[0] in ("Z","X"): refused()
    return hashlib.sha256(str((info.st_dev,info.st_ino,fields[19],os.readlink(root+"/exe"))).encode("utf-8")).hexdigest()
birth=process_key()
sensitive=re.compile(${JSON.stringify("(?:^|[^\\w])(?:" + labelTerms + ")(?=$|[^\\w])")},re.I)
confusables=str.maketrans(${JSON.stringify(confusables)})
def sensitive_name(name):
    normalized="".join(c for c in unicodedata.normalize("NFKC",name) if unicodedata.category(c)!="Cf").lower()
    return bool(sensitive.search(normalized) or sensitive.search(normalized.translate(confusables)))
def ordinary(obj):
    if obj is None or obj.get_process_id()!=t["pid"] or obj.get_role()==Atspi.Role.PASSWORD_TEXT: refused()
    name=obj.get_name() or ""
    if sensitive_name(name): refused()
    return name
d=Atspi.get_desktop(0); app=None
for i in range(min(d.get_child_count(),1024)):
    candidate=d.get_child_at_index(i)
    if candidate and candidate.get_process_id()==t["pid"]: app=candidate; break
if app is None or t["window"]>=app.get_child_count(): refused()
window=app.get_child_at_index(t["window"]); obj=window; ordinary(obj)
for index in t["path"]:
    if index>=obj.get_child_count(): refused()
    obj=obj.get_child_at_index(index); ordinary(obj)
name=ordinary(obj); states=obj.get_state_set()
if obj.get_role()!=Atspi.Role.PUSH_BUTTON or not all(states.contains(s) for s in (Atspi.StateType.ENABLED,Atspi.StateType.SENSITIVE,Atspi.StateType.VISIBLE,Atspi.StateType.SHOWING)): refused()
if len(name.encode("utf-16-le"))//2>120 or any(ord(c)<32 or ord(c)==127 for c in name): refused()
action=obj.get_action_iface()
if action is None or action.get_n_actions()!=1 or action.get_action_name(0)!="click": refused()
row={"processKey":birth,"windowKey":window.path,"elementKey":obj.path,"role":obj.get_role_name(),"name":name,"nameHash":hashlib.sha256(name.encode("utf-8")).hexdigest(),"sensitive":False,"enabled":True}
if t["mode"]=="inspect": print(json.dumps(row,ensure_ascii=False,separators=(",",":")))
elif t["mode"]=="invoke":
    expected=t["expected"]
    if any(row[k]!=expected[k] for k in ("processKey","windowKey","elementKey","role","nameHash")) or process_key()!=birth: refused()
    # Exactly one OS mutation. No retry, alternative action or synthetic input.
    print(json.dumps({"completed":bool(action.do_action(0))}))
else: refused()
`;
export interface LinuxControlObservation { processKey: string; windowKey: string; elementKey: string; role: string; name: string; nameHash: string; sensitive: boolean; enabled: boolean }
async function helper(target: object, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  try {
    const result = await promisify(execFile)("/usr/bin/python3", ["-I", "-c", ATSPI_CONTROL_SCRIPT, JSON.stringify(target)], { signal, timeout: 5000, killSignal: "SIGKILL", maxBuffer: 8192, encoding: "utf8", env: linuxScreenEnvironment(), windowsHide: true });
    return JSON.parse(result.stdout) as unknown;
  } catch { throw Error("Accessibility action unavailable or uncertain; ask the human to inspect the chosen ordinary button. Do not retry automatically."); }
}
export async function inspectLinuxControl(target: object, path: readonly number[], signal: AbortSignal): Promise<LinuxControlObservation> {
  return await helper({ ...target, path, mode: "inspect" }, signal) as LinuxControlObservation;
}
export async function invokeLinuxControl(target: object, path: readonly number[], expected: LinuxControlObservation, signal: AbortSignal): Promise<boolean> {
  const { processKey, windowKey, elementKey, role, nameHash } = expected;
  const value = await helper({ ...target, path, expected: { processKey, windowKey, elementKey, role, nameHash }, mode: "invoke" }, signal) as { completed?: unknown };
  return value?.completed === true;
}

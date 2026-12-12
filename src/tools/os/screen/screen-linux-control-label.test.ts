import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { ATSPI_CONTROL_SCRIPT } from "./screen-linux-control-atspi.js";
// Executed Python, simulated GI/process tree. No desktop or native input calls.
const setup = String.raw`
import sys,types,json,os,builtins,io
v=json.load(sys.stdin)
os.getuid=lambda:1
os.stat=lambda *a,**k:types.SimpleNamespace(st_uid=1,st_dev=1,st_ino=2)
os.readlink=lambda *a:'own-fixture'
builtins.open=lambda *a,**k:io.StringIO('1 (own) '+' '.join(['S']+['0']*18+['42']))
class Node:
 path='/own/button'
 def __init__(self,level=0): self.level=level
 def get_child_count(self): return 1
 def get_child_at_index(self,i): return Node(self.level+1)
 def get_process_id(self): return 12345
 def get_role(self): return 1
 def get_role_name(self): return 'push button'
 def get_name(self): return v['name']
 def get_state_set(self): return self
 def contains(self,state): return True
 def get_action_iface(self): return self
 def get_n_actions(self): return 1
 def get_action_name(self,i): return 'click'
 def do_action(self,i): raise RuntimeError('No action allowed in inspect fixture')
atspi=types.SimpleNamespace(get_desktop=lambda n:Node(),Role=types.SimpleNamespace(PASSWORD_TEXT=99,PUSH_BUTTON=1),StateType=types.SimpleNamespace(ENABLED=1,SENSITIVE=2,VISIBLE=3,SHOWING=4))
sys.modules['gi']=types.SimpleNamespace(require_version=lambda *a:None)
sys.modules['gi.repository']=types.SimpleNamespace(Atspi=atspi)
`;
function inspect(name: string) {
  return spawnSync(process.platform === "win32" ? "python" : "/usr/bin/python3", ["-I", "-X", "utf8", "-c", setup + "\nexec(" + JSON.stringify(ATSPI_CONTROL_SCRIPT) + ")", JSON.stringify({ pid: 12345, window: 0, path: [], mode: "inspect" })], { input: JSON.stringify({ name }), encoding: "utf8", timeout: 5000, windowsHide: true });
}
it.each(["Pass\u200bword", "P\u0430ssword", "Ｐａｓｓｗｏｒｄ", "Passwort", "mot de passe", "пароль", "contraseña", "senha", "chiave API"])("keeps both host and real Python helper refusing %s, with ordinary recovery", name => {
  const refused = inspect(name); expect(refused.error).toBeUndefined(); expect(refused.status).not.toBe(0); expect(refused.stdout).toBe(""); expect(refused.stderr).toContain("Ask the human to select an ordinary button");
  for (const ordinary of ["Salva", "Сохранить", "Start tokenization"]) {
    const accepted = inspect(ordinary); expect(accepted.error).toBeUndefined(); expect(accepted.status, accepted.stderr).toBe(0);
    expect(JSON.parse(accepted.stdout).name).toBe(ordinary);
  }
});

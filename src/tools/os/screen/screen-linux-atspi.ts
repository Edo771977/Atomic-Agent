/** Fixed read-only AT-SPI helper. No script, module path or environment comes from a page. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
export const ATSPI_SNAPSHOT_SCRIPT = String.raw`
import json,sys,re
import gi
gi.require_version("Atspi","2.0")
from gi.repository import Atspi
t=json.loads(sys.argv[1])
desktop=Atspi.get_desktop(0)
app=None
for i in range(min(desktop.get_child_count(),1024)):
    candidate=desktop.get_child_at_index(i)
    if candidate and candidate.get_process_id()==t["pid"]:
        app=candidate
        break
if app is None or t["window"]>=app.get_child_count():
    raise RuntimeError("Selected accessibility window unavailable")
window=app.get_child_at_index(t["window"])
queue=[(window,[])]; elements=[]; visited=0; truncated=False
owner={k:t[k] for k in ("sessionId","appId","generation")}
def encoded(value): return len(json.dumps(value,ensure_ascii=False,separators=(",",":")).encode("utf-8"))
# Reserve the complete envelope, a conservative true flag and the final newline.
remaining=65535-encoded({"snapshot":{"version":1,**owner,"elements":[]},"truncated":False})
while queue and visited<2000 and len(elements)<200:
    obj,path=queue.pop(0); visited+=1
    states=obj.get_state_set()
    if states.contains(Atspi.StateType.VISIBLE) and states.contains(Atspi.StateType.SHOWING):
        component=obj.get_component_iface()
        if component:
            box=component.get_extents(Atspi.CoordType.SCREEN)
            if box.width>0 and box.height>0:
                name=obj.get_name() or ""
                if len(name.encode("utf-16-le"))//2>120 or any(ord(c)<32 or ord(c)==127 for c in name): name="[name omitted: length]"; truncated=True
                sensitive=obj.get_role()==Atspi.Role.PASSWORD_TEXT
                row={"path":path,"role":obj.get_role_name(),"name":name,"x":box.x,"y":box.y,"width":box.width,"height":box.height,"actions":[],"enabled":states.contains(Atspi.StateType.ENABLED),"sensitive":sensitive}
                if not sensitive:
                    text=obj.get_text_iface()
                    if text:
                        size=text.get_character_count()
                        # Omit whole values before serialization: clipping could split a secret.
                        if size<=1024:
                            value=re.sub(r"\r\n|[\r\n\t]"," ",text.get_text(0,size))
                            if len(value.encode("utf-8"))<=1024 and not any(ord(c)<32 or ord(c)==127 for c in value): row["value"]=value
                            else: truncated=True
                        else: truncated=True
                cost=encoded(row)+(1 if elements else 0)
                if cost>remaining and "value" in row:
                    del row["value"]; truncated=True
                    cost=encoded(row)+(1 if elements else 0)
                if cost>remaining: truncated=True; break
                elements.append(row); remaining-=cost
    count=obj.get_child_count()
    if len(path)<14:
        for i in range(min(count,200)):
            if len(queue)>=2000: truncated=True; break
            child=obj.get_child_at_index(i)
            if child: queue.append((child,path+[i]))
        if count>200: truncated=True
    elif count: truncated=True
if queue: truncated=True
owner={k:t[k] for k in ("sessionId","appId","generation")}
print(json.dumps({"snapshot":{"version":1,**owner,"elements":elements},"truncated":truncated},ensure_ascii=False,separators=(",",":")))
`;
export function linuxScreenEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" };
  for (const key of ["DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS", "DISPLAY", "XDG_RUNTIME_DIR", "XAUTHORITY"]) if (process.env[key]) env[key] = process.env[key];
  return env;
}
export async function captureLinuxAtspi(target: object, signal: AbortSignal): Promise<string> {
  // -I excludes cwd, PYTHONPATH, user site modules and Python startup settings.
  const result = await promisify(execFile)("/usr/bin/python3", ["-I", "-c", ATSPI_SNAPSHOT_SCRIPT, JSON.stringify(target)],
    { signal, timeout: 5000, killSignal: "SIGKILL", maxBuffer: 65536, encoding: "utf8", env: linuxScreenEnvironment(), windowsHide: true });
  return result.stdout;
}

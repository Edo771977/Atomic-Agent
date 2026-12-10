import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { ATSPI_SNAPSHOT_SCRIPT } from "./screen-linux-atspi.js";
import { parseScreenElementSnapshot } from "./screen-element-contract.js";

const owner = { sessionId: "fixture", appId: "fixture.editor", generation: "window:1" };
// Real isolated Python, simulated GI/AT-SPI tree; never inspects a desktop.
function capture(value: string, count = 1) {
  const setup = String.raw`
import sys,types,json
v=json.load(sys.stdin)
class Node:
 def __init__(self,level=0): self.level=level
 def get_child_count(self): return 1 if self.level<2 else v['count'] if self.level==2 else 0
 def get_child_at_index(self,i): return Node(self.level+1)
 def get_process_id(self): return 12345
 def get_state_set(self): return self
 def contains(self,state): return True
 def get_component_iface(self): return self
 def get_extents(self,coord): return types.SimpleNamespace(x=1,y=1,width=100,height=20)
 def get_name(self): return 'Ordinary'
 def get_role(self): return 1
 def get_role_name(self): return 'text'
 def get_text_iface(self): return self
 def get_character_count(self): return len(v['value'])
 def get_text(self,start,end): return v['value'][start:end]
atspi=types.SimpleNamespace(get_desktop=lambda n:Node(),StateType=types.SimpleNamespace(VISIBLE=1,SHOWING=2,ENABLED=3),Role=types.SimpleNamespace(PASSWORD_TEXT=99),CoordType=types.SimpleNamespace(SCREEN=1))
sys.modules['gi']=types.SimpleNamespace(require_version=lambda *args:None)
sys.modules['gi.repository']=types.SimpleNamespace(Atspi=atspi)
`;
  const result = spawnSync(process.platform === "win32" ? "python" : "/usr/bin/python3", ["-I", "-c", setup + "\nexec(" + JSON.stringify(ATSPI_SNAPSHOT_SCRIPT) + ")", JSON.stringify({ ...owner, pid: 12345, window: 0 })],
    { input: JSON.stringify({ value, count }), encoding: "utf8", timeout: 5000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
  expect(result.error).toBeUndefined(); expect(result.status, result.stderr).toBe(0);
  return { raw: result.stdout, value: JSON.parse(result.stdout) };
}
it("omits long values before serializing while ordinary values remain accepted", () => {
  const oversized = capture("x".repeat(65000));
  expect(oversized.raw).not.toContain("x".repeat(100)); expect(oversized.value.truncated).toBe(true);
  expect(parseScreenElementSnapshot(JSON.stringify(oversized.value.snapshot), owner)).not.toBeNull();
  const ordinary = capture('a/b // 1/2 react/jsx-runtime https:// "');
  expect(ordinary.value.snapshot.elements[0].value).toBe('a/b // 1/2 react/jsx-runtime https:// "');
  expect(ordinary.value.truncated).toBe(false);
});
it("bounds the complete UTF8 envelope of a text-rich window to 64 KiB", () => {
  for (const text of ["a".repeat(1024), "é".repeat(1024), "😀".repeat(300), '\\"'.repeat(500)]) {
    const result = capture(text, 199);
    expect(Buffer.byteLength(result.raw)).toBeLessThanOrEqual(65536);
    expect(result.value.truncated).toBe(true);
    expect(result.value.snapshot.elements.length).toBeGreaterThan(0);
    expect(parseScreenElementSnapshot(JSON.stringify(result.value.snapshot), owner)).not.toBeNull();
  }
});
it("normalizes multiline values without losing ordinary text or an open quote", () => {
  const result = capture('first\r\nsecond\nthird\rfourth\t"');
  expect(result.value.snapshot.elements[0].value).toBe('first second third fourth "');
  expect(parseScreenElementSnapshot(JSON.stringify(result.value.snapshot), owner)).not.toBeNull();
});

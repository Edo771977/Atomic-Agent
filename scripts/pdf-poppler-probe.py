"""Windows only. Measure a single installed pdftoppm using its retained process handle."""
import ctypes as c
import json
import os
import subprocess
import sys
import time

if os.environ.get("ATOMIC_AGENT_PDF_PROBE") != "1" or sys.platform != "win32":
    sys.exit(2)

binary = sys.argv[1]
assert os.path.isabs(binary) and os.path.basename(binary).lower() == "pdftoppm.exe"
data = sys.stdin.buffer.read(65537)
assert 0 < len(data) <= 65536
start = time.monotonic()
with subprocess.Popen([binary, "-singlefile", "-r", "200", "-png", "-"],
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                      creationflags=subprocess.CREATE_NO_WINDOW) as child:
    png, _ = child.communicate(data, timeout=25)
    handle = c.c_void_p(int(child._handle))
    times = (c.c_uint64 * 4)()
    if not c.windll.kernel32.GetProcessTimes(handle, *(c.byref(times, i * 8) for i in range(4))):
        raise c.WinError()
    # PROCESS_MEMORY_COUNTERS starts with two DWORDs followed by eight SIZE_Ts.
    counters = c.create_string_buffer(8 + 8 * c.sizeof(c.c_size_t))
    if not c.windll.psapi.GetProcessMemoryInfo(handle, counters, len(counters)):
        raise c.WinError()
    print(json.dumps(dict(pid=child.pid, cpu=(times[2]+times[3])/10000,
                          rss=c.c_size_t.from_buffer(counters, 8).value/1024,
                          ms=(time.monotonic()-start)*1000)), file=sys.stderr)
    if child.returncode == 0:
        sys.stdout.buffer.write(png)

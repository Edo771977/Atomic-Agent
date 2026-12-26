// Local Windows helper for sample-run-memory.mjs. Compile with the system
// .NET Framework compiler. Only a job created here can be terminated.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

static class MemoryGuard {
    const uint Suspended = 4;
    const int JobProcessIds = 3;
    const int StopFailed = 5;
    const int Stopped = 4;
    static IntPtr job;
    static IntPtr rootHandle;
    static int root;
    static StreamWriter output;
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    static long started;
    static long Elapsed { get { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - started; } }

    [StructLayout(LayoutKind.Sequential)]
    struct Startup {
        public int size;
        public IntPtr reserved, desktop, title;
        public int x, y, width, height, cols, rows, attr, flags;
        public short show, reservedSize;
        public IntPtr reservedPtr, stdin, stdout, stderr;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Child {
        public IntPtr process, thread;
        public int pid, tid;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Entry {
        public int size, usage, pid;
        public IntPtr heap;
        public int module, threads, parent, priority, flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name;
    }
    [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr handle, int type, byte[] data, int length);
    [DllImport("kernel32", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr handle, IntPtr process);
    [DllImport("kernel32", SetLastError = true)] static extern bool IsProcessInJob(IntPtr process, IntPtr handle, out bool member);
    [DllImport("kernel32", SetLastError = true)] static extern bool TerminateJobObject(IntPtr handle, int code);
    [DllImport("kernel32", SetLastError = true)]
    static extern bool QueryInformationJobObject(IntPtr handle, int type, byte[] data, int length, IntPtr used);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcess(string app, StringBuilder line, IntPtr proc, IntPtr thread,
        bool inherit, uint flags, IntPtr env, string cwd, ref Startup startup, out Child child);
    [DllImport("kernel32", SetLastError = true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32", SetLastError = true)] static extern bool TerminateProcess(IntPtr process, int code);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32", SetLastError = true)] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(int flags, int pid);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool Process32First(IntPtr snapshot, ref Entry entry);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool Process32Next(IntPtr snapshot, ref Entry entry);

    // Capture the error before cleanup or another P/Invoke changes it.
    class NativeFailure : Exception {
        public readonly int code;
        public NativeFailure(string step) : base(step) { code = Marshal.GetLastWin32Error(); }
    }

    static int[] Members() {
        for (int count = 32; count <= 131072; count *= 2) {
            var bytes = new byte[8 + IntPtr.Size * count];
            if (QueryInformationJobObject(job, JobProcessIds, bytes, bytes.Length, IntPtr.Zero)) {
                int n = BitConverter.ToInt32(bytes, 4);
                if (n != BitConverter.ToInt32(bytes, 0)) continue;
                return Enumerable.Range(0, n).Select(i => BitConverter.ToInt32(bytes, 8 + i * IntPtr.Size)).ToArray();
            }
            if (Marshal.GetLastWin32Error() != 234) throw new NativeFailure("QueryInformationJobObject"); // ERROR_MORE_DATA
        }
        throw new InvalidOperationException("job enumeration limit");
    }

    static Dictionary<int, int> Parents() {
        var result = new Dictionary<int, int>();
        var snapshot = CreateToolhelp32Snapshot(2, 0);
        if (snapshot == new IntPtr(-1)) throw new NativeFailure("CreateToolhelp32Snapshot");
        try {
            var entry = new Entry { size = Marshal.SizeOf(typeof(Entry)) };
            if (!Process32First(snapshot, ref entry)) throw new NativeFailure("Process32First");
            do { result[entry.pid] = entry.parent; } while (Process32Next(snapshot, ref entry));
            if (Marshal.GetLastWin32Error() != 18) throw new NativeFailure("Process32Next"); // ERROR_NO_MORE_FILES
        } finally { CloseHandle(snapshot); }
        return result;
    }

    class Row {
        public int pid, ppid;
        public string name, started;
        public long privateBytes, residentBytes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Memory {
        public int size, faults;
        public UIntPtr peak, workingSet, poolPeak, pool, nonPagedPeak, nonPaged, pagefile, pagefilePeak, privateUsage;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct BasicInfo {
        public IntPtr reserved, peb, padding, more, pid, parent;
    }
    [DllImport("kernel32", SetLastError = true)]
    static extern IntPtr OpenProcess(int access, bool inherit, int id);
    [DllImport("kernel32", SetLastError = true)] static extern bool K32GetProcessMemoryInfo(IntPtr process, ref Memory info, int size);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetProcessTimes(IntPtr process, out long birth, out long exit, out long kernel, out long user);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int length);
    [DllImport("ntdll")] static extern int NtQueryInformationProcess(IntPtr process, int type, out BasicInfo info, int size, IntPtr length);

    // Query the handles directly. Process.GetProcessById refreshes system-wide
    // counters on this runtime and can take seconds per process on a busy host.
    static IntPtr Open(int id) {
        const int QueryAndSynchronize = 0x00100400;
        var handle = OpenProcess(QueryAndSynchronize, false, id);
        if (handle == IntPtr.Zero) {
            var failure = new NativeFailure("OpenProcess");
            // A PID that disappeared after enumeration is no longer live.
            if (failure.code != 87 || (job == IntPtr.Zero && id == root)) throw failure;
        }
        return handle;
    }

    static Row Read(int id, IntPtr handle, int parent) {
        uint state = WaitForSingleObject(handle, 0);
        if (state == 0) return null;
        if (job == IntPtr.Zero && state == uint.MaxValue) throw new NativeFailure("WaitForSingleObject");
        if (job != IntPtr.Zero) {
            bool member;
            if (!IsProcessInJob(handle, job, out member)) throw new NativeFailure("IsProcessInJob");
            if (!member) return null;
            BasicInfo info;
            if (id != root && NtQueryInformationProcess(handle, 0, out info, Marshal.SizeOf(typeof(BasicInfo)), IntPtr.Zero) == 0)
                parent = info.parent.ToInt32();
        }
        long birth, exit, kernel, user;
        var counters = new Memory { size = Marshal.SizeOf(typeof(Memory)) };
        bool timed = GetProcessTimes(handle, out birth, out exit, out kernel, out user);
        if (!timed || !K32GetProcessMemoryInfo(handle, ref counters, counters.size)) {
            var failure = new NativeFailure(timed ? "K32GetProcessMemoryInfo" : "GetProcessTimes");
            if (WaitForSingleObject(handle, 0) == 0) return null;
            throw failure;
        }
        int length = 32768;
        var path = new StringBuilder(length);
        string name = QueryFullProcessImageName(handle, 0, path, ref length)
            ? Path.GetFileNameWithoutExtension(path.ToString()) : "";
        return new Row { pid = id, ppid = parent, started = DateTime.FromFileTimeUtc(birth).Ticks.ToString(),
            name = name, privateBytes = (long)counters.privateUsage.ToUInt64(),
            residentBytes = (long)counters.workingSet.ToUInt64() };
    }

    static List<Row> Sample(bool attached, out int unreadable) {
        unreadable = 0;
        var parents = attached ? Parents() : null;
        var ids = new List<int>(attached ? new int[] { root } : Members());
        var rows = new List<Row>();
        var births = new Dictionary<int, long>();
        for (int i = 0; i < ids.Count; i++) {
            int id = ids[i], parent = 0;
            if (attached && id != root) parent = parents[id];
            IntPtr handle = IntPtr.Zero;
            try {
                handle = id == root ? rootHandle : Open(id);
                if (handle == IntPtr.Zero) continue;
                var row = Read(id, handle, parent);
                if (row == null) continue;
                if (attached) {
                    long birth = long.Parse(row.started);
                    if (id != root && birth < births[parent]) continue;
                    births[id] = birth;
                    foreach (var pair in parents)
                        if (pair.Value == id && !ids.Contains(pair.Key)) ids.Add(pair.Key);
                }
                rows.Add(row);
            } catch (NativeFailure) {
                // A snapshot PPID alone cannot prove ancestry after PID reuse.
                // Never relax membership checks for a job or lose the root.
                if (!attached || id == root) throw;
                unreadable++;
            } finally { if (id != root && handle != IntPtr.Zero) CloseHandle(handle); }
        }
        return rows;
    }

    static void Write(object record) {
        stage = "write output";
        output.WriteLine(json.Serialize(record));
        output.Flush();
    }
    static bool Stop() {
        if (job == IntPtr.Zero) return false;
        // Hold the exact process objects across termination. A newly reused
        // PID cannot authorize a kill. The job also covers late descendants.
        var handles = new List<IntPtr>();
        try {
            foreach (int id in Members()) {
                var handle = Open(id);
                if (handle == IntPtr.Zero) continue;
                bool member;
                if (IsProcessInJob(handle, job, out member) && member) handles.Add(handle);
                else CloseHandle(handle);
            }
            if (!TerminateJobObject(job, Stopped)) { Report(new NativeFailure("TerminateJobObject")); return false; }
            var timer = Stopwatch.StartNew();
            do {
                if (handles.All(h => WaitForSingleObject(h, 0) == 0) && Members().Length == 0) return true;
                Thread.Sleep(10);
            } while (timer.ElapsedMilliseconds < 2000);
            return false;
        } finally {
            foreach (var handle in handles) CloseHandle(handle);
        }
    }
    static int Report(Exception error) {
        var native = error as NativeFailure;
        if (native != null)
            Console.Error.WriteLine("sample-run-memory: {0} failed, win32={1}", native.Message, native.code);
        else {
            // Exception messages can include paths or arguments.
            int hr = error.HResult;
            string code = (hr >> 16 & 0xffff) == 0x8007 ? (hr & 0xffff).ToString() : "n/a";
            Console.Error.WriteLine("sample-run-memory: {0} failed ({1}), win32={2}, HRESULT=0x{3:X8}",
                stage, error.GetType().Name, code, hr);
        }
        return StopFailed;
    }
    static string stage = "parse";
    static int Failed(string step) {
        Console.Error.WriteLine("sample-run-memory: {0}, win32=n/a", step);
        return StopFailed;
    }
    static int Run(string[] args) {
        int interval = int.Parse(args[2]);
        long limit = long.Parse(args[3]);
        root = int.Parse(args[4]);
        bool attached = root != 0;
        Child child = new Child();
        if (root == 0) {
            job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new NativeFailure("CreateJobObject");
            // JOBOBJECT_EXTENDED_LIMIT_INFORMATION. The first two fields
            // are LARGE_INTEGER on both ABIs, followed by LimitFlags.
            var limits = new byte[IntPtr.Size == 8 ? 144 : 112];
            const int KillOnJobClose = 0x2000;
            BitConverter.GetBytes(KillOnJobClose).CopyTo(limits, 16);
            if (!SetInformationJobObject(job, 9, limits, limits.Length)) throw new NativeFailure("SetInformationJobObject");
            var info = new Startup { size = Marshal.SizeOf(typeof(Startup)) };
            if (!CreateProcess(args[5], new StringBuilder(args[6]), IntPtr.Zero, IntPtr.Zero,
                               true, Suspended, IntPtr.Zero, null, ref info, out child)) {
                Console.Error.WriteLine("sample-run-memory: cannot start command");
                return 2;
            }
            root = child.pid;
            rootHandle = child.process;
            if (!AssignProcessToJobObject(job, rootHandle)) {
                var failure = new NativeFailure("AssignProcessToJobObject");
                TerminateProcess(rootHandle, StopFailed);
                CloseHandle(child.thread);
                throw failure;
            }
        } else {
            rootHandle = Open(root);
        }
        Write(new { kind = "start", elapsedMs = Elapsed, pid = root, attached,
            platform = "win32", intervalMs = interval, stopPrivateBytes = limit < 0 ? (long?)null : limit,
            program = args[7], argCount = int.Parse(args[8]) });
        bool first = true;
        while (true) {
            int unreadable;
            stage = "sample";
            var rows = Sample(attached, out unreadable);
            if (rows.Count == 0) {
                if (attached && WaitForSingleObject(rootHandle, 0) == 0) return 0;
                if (!attached && Members().Length == 0 && WaitForSingleObject(rootHandle, 0) == 0) {
                    int code;
                    if (!GetExitCodeProcess(rootHandle, out code)) throw new NativeFailure("GetExitCodeProcess");
                    if (code == Stopped) {
                        Console.Error.WriteLine("sample-run-memory: command returned reserved exit code 4 without a guard stop");
                        return 1;
                    }
                    if (code == StopFailed) return Failed("command exited with code 5");
                    return code;
                }
                if (first) { stage = "empty first sample"; throw new IOException(); }
            } else {
                long bytes = rows.Sum(row => row.privateBytes);
                long rss = rows.Sum(row => row.residentBytes);
                if (attached)
                    Write(new { kind = "sample", elapsedMs = Elapsed, pid = root, privateBytes = bytes,
                        residentBytes = rss, processes = rows, unreadableProcesses = unreadable });
                else Write(new { kind = "sample", elapsedMs = Elapsed, pid = root, privateBytes = bytes, residentBytes = rss, processes = rows });
                if (limit >= 0 && bytes > limit) {
                    if (attached)
                        Write(new { kind = "stop", elapsedMs = Elapsed, pid = root, reason = "private-over-limit",
                            privateBytes = bytes, residentBytes = rss, limitBytes = limit, processes = rows, unreadableProcesses = unreadable });
                    else Write(new { kind = "stop", elapsedMs = Elapsed, pid = root, reason = "private-over-limit",
                        privateBytes = bytes, residentBytes = rss, limitBytes = limit, processes = rows });
                    Console.Error.WriteLine("sample-run-memory: private memory {0:F0} MB is over {1} MB for pid {2}",
                        bytes / 1048576.0, limit / 1048576.0, root);
                    if (attached) return Failed("--pid limit exceeded, observation only, no stop attempted");
                    return Stop() ? Stopped : Failed("cannot verify shutdown of the process tree");
                }
            }
            if (first && !attached) {
                if (ResumeThread(child.thread) == uint.MaxValue) throw new NativeFailure("ResumeThread");
                CloseHandle(child.thread);
            }
            first = false;
            Thread.Sleep(interval);
        }
    }
    static int Main(string[] args) {
        try {
            started = long.Parse(args[1]);
            stage = "open output";
            using (output = new StreamWriter(args[0], true, new UTF8Encoding(false))) {
                int code;
                try { stage = "initialize"; code = Run(args); }
                catch (Exception error) {
                    if (job != IntPtr.Zero) TerminateJobObject(job, StopFailed);
                    code = Report(error);
                }
                Write(new { kind = "end", elapsedMs = Elapsed, code, signal = (string)null, verified = code == Stopped });
                return code;
            }
        } catch (Exception error) { return Report(error); }
        finally {
            if (rootHandle != IntPtr.Zero) CloseHandle(rootHandle);
            if (job != IntPtr.Zero) CloseHandle(job);
        }
    }
}

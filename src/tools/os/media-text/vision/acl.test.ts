import { afterEach, expect, it, vi } from "vitest";
import { checkPermissions } from "./host.js";

const { inspect, getfacl } = vi.hoisted(() => ({ inspect: vi.fn(), getfacl: vi.fn() }));
vi.mock("node:fs", async original => ({ ...await original<typeof import("node:fs")>(), statSync: inspect }));
vi.mock("node:child_process", async original => ({ ...await original<typeof import("node:child_process")>(), execFile: getfacl }));

const paths = ["/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu", "/lib64", "/usr/lib64", "/usr/lib"]
  .map(dir => dir + "/libc.so.6");
const file = "/home/user/llm/sub folder/file";
const check = () => checkPermissions(file, { uid: 42n, gid: 42n, mode: 0o664n }, 42, async () => true);
const denied = { reason: "identity", detail: "cartella non protetta" };
const safe = { uid: 0, mode: 0o755, isFile: () => true };

function simulate(entries: Map<string, typeof safe>, ffi = true) {
  inspect.mockImplementation((name: string) => {
    const entry = entries.get(name);
    if (!entry) throw Error("missing");
    return entry;
  });
  const listxattr = vi.fn(() => 0n);
  const dlopen = vi.fn(() => ({ functions: { listxattr } }));
  vi.stubGlobal("process", Object.create(process, {
    platform: { value: "linux" }, arch: { value: "x64" },
    getBuiltinModule: { value: (id: string) => id === "node:ffi" && ffi ? { dlopen } : undefined },
  }));
  return { dlopen, listxattr };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each(paths)("checks ACLs with only %s installed", async path => {
  const { dlopen, listxattr } = simulate(new Map([[path, safe]]));
  await expect(check()).resolves.toBeUndefined();
  expect(dlopen).toHaveBeenCalledExactlyOnceWith(path, expect.any(Object));
  expect(listxattr).toHaveBeenCalledOnce();
});

it.each([{ mode: 0o757 }, { mode: 0o775 }, { uid: 13 }, { isFile: () => false }])(
  "skips an unsafe candidate and takes the first trusted file", async invalid => {
    const { dlopen } = simulate(new Map(paths.map((path, i) => [path, i ? safe : { ...safe, ...invalid }])));
    await expect(check()).resolves.toBeUndefined();
    expect(dlopen).toHaveBeenCalledExactlyOnceWith(paths[1], expect.any(Object));
  });

it("refuses without any verified path", async () => {
  const { dlopen } = simulate(new Map(paths.map(path => [path, { ...safe, mode: 0o777 }])));
  await expect(check()).rejects.toMatchObject(denied);
  expect(dlopen).not.toHaveBeenCalled();
  expect(getfacl).not.toHaveBeenCalled();
});

const simple = "user::rw-\ngroup::rw-\nother::r--\n\n";
it.each([simple, "", simple + "default:user::rwx\n", "user::rw-\nuser:123:rw-\ngroup::rw-\nmask::rw-\nother::r--\n"])(
  "without FFI accepts only the three base entries %#", async output => {
    simulate(new Map([[paths[2]!, safe], ["/usr/bin/getfacl", safe]]), false);
    getfacl.mockImplementation((_bin, _args, _options, done) => done(null, output, ""));
    if (output === simple) await expect(check()).resolves.toBeUndefined();
    else await expect(check()).rejects.toMatchObject(denied);
    expect(getfacl).toHaveBeenCalledExactlyOnceWith("/usr/bin/getfacl", ["-cpn", "--", file],
      expect.objectContaining({ env: { LC_ALL: "C" } }), expect.any(Function));
  });

it("never runs an untrusted ACL reader", async () => {
  simulate(new Map([[paths[2]!, safe], ["/usr/bin/getfacl", { ...safe, mode: 0o777 }]]), false);
  await expect(check()).rejects.toMatchObject(denied);
  expect(getfacl).not.toHaveBeenCalled();
});

it.each(["/usr/bin/getfacl", "/bin/getfacl"])("uses %s without FFI or a known libc", async reader => {
  simulate(new Map([[reader, safe]]), false);
  getfacl.mockImplementation((_bin, _args, _options, done) => done(null, simple, ""));
  await expect(check()).resolves.toBeUndefined();
  expect(inspect.mock.calls.flat()).not.toContainEqual(expect.stringContaining("libc"));
  expect(getfacl).toHaveBeenCalledExactlyOnceWith(reader, ["-cpn", "--", file],
    { env: { LC_ALL: "C" }, timeout: 1000, maxBuffer: 65536, encoding: "utf8" }, expect.any(Function));
});

it.each([{ uid: 42 }, { mode: 0o775 }, { mode: 0o757 }, { isFile: () => false }])(
  "never runs an unsafe /bin/getfacl %#", async invalid => {
    simulate(new Map([["/bin/getfacl", { ...safe, ...invalid }]]), false);
    getfacl.mockImplementation((_bin, _args, _options, done) => done(null, simple, ""));
    await expect(check()).rejects.toMatchObject(denied);
    expect(getfacl).not.toHaveBeenCalled();
  });

it("accepts a private file without a reader after removing group write", async () => {
  simulate(new Map(), false);
  await expect(check()).rejects.toMatchObject(denied);
  await expect(checkPermissions(file, { uid: 42n, gid: 42n, mode: 0o644n }, 42)).resolves.toBeUndefined();
  expect(getfacl).not.toHaveBeenCalled();
});

it.each([
  ["nonzero exit", { code: 1 }, ""],
  ["stderr", null, "PRIVATE_SENTINEL"],
  ["timeout at 1 s", { killed: true, signal: "SIGTERM" }, ""],
  ["stdout over 64 KiB", { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }, ""],
] as const)("rejects %s even with plausible partial stdout", async (_, error, warning) => {
  simulate(new Map([[paths[0]!, safe], ["/usr/bin/getfacl", safe], ["/bin/getfacl", safe]]), false);
  getfacl.mockImplementation((_bin, _args, _options, done) => done(error, simple, warning));
  await expect(check()).rejects.toMatchObject(denied);
  expect(getfacl).toHaveBeenCalledExactlyOnceWith("/usr/bin/getfacl", ["-cpn", "--", file],
    expect.objectContaining({ timeout: 1000, maxBuffer: 65536 }), expect.any(Function));
});

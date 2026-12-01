import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recipeCommand, type RecipeCommandDeps } from "./recipe-command.js";
import { RECIPE_FILE_MAX_BYTES } from "../recipes/index.js";

vi.mock("node:fs", async original => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, statSync: vi.fn(actual.statSync), fstatSync: vi.fn(actual.fstatSync),
    openSync: vi.fn(actual.openSync), closeSync: vi.fn(actual.closeSync),
    readSync: vi.fn(actual.readSync), readFileSync: vi.fn(actual.readFileSync) };
});

const GOOD = 'title: Inert inspection\nprompt: Summarise the project notes.\n';
let root: string;
let file: string;
let real: typeof import("node:fs");
let markers: Array<[string, string | undefined]>;
beforeEach(async () => {
  real = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(fs.statSync).mockReset().mockImplementation(real.statSync);
  vi.mocked(fs.fstatSync).mockReset().mockImplementation(real.fstatSync);
  vi.mocked(fs.openSync).mockReset().mockImplementation(real.openSync);
  vi.mocked(fs.closeSync).mockReset().mockImplementation(real.closeSync);
  vi.mocked(fs.readSync).mockReset().mockImplementation(real.readSync);
  vi.mocked(fs.readFileSync).mockReset().mockImplementation(real.readFileSync);
  markers = Object.entries(process.env).filter(([key]) => key.toUpperCase() === "ATOMIC_AGENT_TOOL_CHILD");
  for (const [key] of markers) delete process.env[key];
  root = fs.mkdtempSync(join(tmpdir(), "recipe-input-boundary-"));
  file = join(root, "recipe.yaml");
  fs.writeFileSync(file, GOOD);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of Object.keys(process.env)) if (key.toUpperCase() === "ATOMIC_AGENT_TOOL_CHILD") delete process.env[key];
  for (const [key, value] of markers) process.env[key] = value;
  fs.rmSync(root, { recursive: true, force: true });
});

async function inspect(args: string[], deps: RecipeCommandDeps = {}) {
  let out = "", err = "";
  const code = await recipeCommand(args, { ...deps, write: text => { out += text; }, writeErr: text => { err += text; } });
  return { code, out, err };
}

describe("recipe inspection file and transport boundaries", () => {
  it.each(["1", "", "0"])("a marked child (%j) cannot gain file access even through an injected reader", async value => {
    process.env.ATOMIC_AGENT_TOOL_CHILD = value;
    const readFile = vi.fn(() => GOOD);
    const result = await inspect(["check", file, "--json"], { readFile });
    expect(result.code).toBe(1);
    expect(result.out).not.toContain("Summarise the project notes");
    expect(result.err + result.out).toMatch(/operator|person.*terminal/i);
    expect(readFile).not.toHaveBeenCalled();
  });
  it("a child may inspect already supplied text without reading a file or granting trust", async () => {
    process.env.ATOMIC_AGENT_TOOL_CHILD = "1";
    const readFile = vi.fn(() => { throw new Error("unexpected file read"); });
    const result = await inspect(["check", "-", "--json"], { readFile, readStdin: async () => GOOD });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).not.toHaveProperty("trusted");
    expect(JSON.parse(result.out)).not.toHaveProperty("approved");
    expect(readFile).not.toHaveBeenCalled();
    expect((await inspect(["check", "atomicagent://recipe/open?title=Hello&prompt=Say%20hello"], { readFile })).code).toBe(0);
  });
  it.each(["https://example.invalid/r.yaml", "ftp://example.invalid/r.yaml", "file:///private/r.yaml", "data:text/yaml,title:x", "\\\\example.invalid\\share\\r.yaml", "//example.invalid/share/r.yaml"])("refuses nonlocal source %s before invoking a reader", async source => {
    const readFile = vi.fn(() => GOOD);
    const fetch = vi.fn(() => { throw new Error("no transport is permitted"); });
    vi.stubGlobal("fetch", fetch);
    try {
      expect((await inspect(["check", source], { readFile })).code).toBe(2);
      expect(readFile).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it("accepts a complete regular file exactly at the byte budget", async () => {
    fs.writeFileSync(file, GOOD + " ".repeat(RECIPE_FILE_MAX_BYTES - Buffer.byteLength(GOOD)));
    expect((await inspect(["check", file])).code).toBe(0);
  });
  it("rejects a special-file snapshot without reading it", async () => {
    vi.mocked(fs.statSync).mockImplementation(((path, options) => {
      const stat = real.statSync(path, options);
      if (!stat) throw new Error("Missing fixture file");
      return String(path) === file ? Object.assign(Object.create(stat), { isFile: () => false, size: 0 }) : stat;
    }) as typeof fs.statSync);
    vi.mocked(fs.fstatSync).mockImplementation(((fd, options) => Object.assign(Object.create(real.fstatSync(fd, options)), { isFile: () => false, size: 0 })) as typeof fs.fstatSync);
    expect((await inspect(["check", file])).code).toBe(1);
    expect(fs.readSync).not.toHaveBeenCalled();
    expect(vi.mocked(fs.readFileSync).mock.calls.filter(([path]) => String(path) === file)).toEqual([]);
  });
  it("rechecks the opened descriptor and closes it when its type changed", async () => {
    vi.mocked(fs.fstatSync).mockImplementation(((fd, options) => Object.assign(Object.create(real.fstatSync(fd, options)), { isFile: () => false })) as typeof fs.fstatSync);
    expect((await inspect(["check", file])).code).toBe(1);
    expect(fs.closeSync).toHaveBeenCalled();
  });
  it("bounds actual reads when a regular file grows after its descriptor snapshot", async () => {
    let grew = false;
    vi.mocked(fs.fstatSync).mockImplementation(((fd, options) => {
      const stat = real.fstatSync(fd, options);
      if (!grew) { grew = true; fs.appendFileSync(file, " ".repeat(RECIPE_FILE_MAX_BYTES * 3)); }
      return stat;
    }) as typeof fs.fstatSync);
    expect((await inspect(["check", file])).code).toBe(1);
    expect(grew).toBe(true);
    expect(vi.mocked(fs.readFileSync).mock.calls.filter(([path]) => String(path) === file)).toEqual([]);
    const reads = vi.mocked(fs.readSync).mock.calls;
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every(([, buffer]) => buffer.byteLength <= RECIPE_FILE_MAX_BYTES + 1)).toBe(true);
    expect(vi.mocked(fs.readSync).mock.results.reduce((sum, result) => sum + Number(result.value ?? 0), 0)).toBeLessThanOrEqual(RECIPE_FILE_MAX_BYTES + 1);
    expect(fs.closeSync).toHaveBeenCalled();
  });
  it("reads a bounded zero-size regular snapshot without trusting its reported size", async () => {
    vi.mocked(fs.fstatSync).mockImplementation(((fd, options) => Object.assign(Object.create(real.fstatSync(fd, options)), { size: 0 })) as typeof fs.fstatSync);
    expect((await inspect(["check", file])).code).toBe(0);
  });
  it("rejects malformed UTF-8 rather than turning bytes into another recipe", async () => {
    fs.writeFileSync(file, Buffer.concat([Buffer.from('{"title":"T","prompt":"Say '), Buffer.from([0xff]), Buffer.from('"}') ]));
    const result = await inspect(["check", file, "--json"]);
    expect(result.code).toBe(1);
    expect(result.out + result.err).toMatch(/UTF-8/i);
  });
  it("bounds an unfinished stdin and releases its listeners", async () => {
    vi.useFakeTimers();
    const stream = new PassThrough();
    vi.spyOn(process, "stdin", "get").mockReturnValue(stream as unknown as typeof process.stdin);
    let result: Awaited<ReturnType<typeof inspect>> | undefined;
    const pending = inspect(["check", "-"]).then(value => { result = value; });
    try {
      await vi.advanceTimersByTimeAsync(30_001);
      expect(result?.code).toBe(1);
      expect(result?.err).toMatch(/time|deadline/i);
      expect(stream.listenerCount("data")).toBe(0);
      await pending;
    } finally { stream.destroy(); }
  });
  it("caps real stdin bytes across chunks", async () => {
    const stream = new PassThrough();
    vi.spyOn(process, "stdin", "get").mockReturnValue(stream as unknown as typeof process.stdin);
    const pending = inspect(["check", "-", "--json"]);
    stream.end(Buffer.from("x".repeat(RECIPE_FILE_MAX_BYTES + 1)));
    expect((await pending).code).toBe(1);
  });
  it("escapes a human report while keeping the JSON recipe content exact", async () => {
    const title = "Report" + "\u202e".repeat(60);
    const text = JSON.stringify({ title, prompt: "Summarise the notes." });
    const plain = await inspect(["check", "-"], { readStdin: async () => text });
    expect(plain.code).toBe(1);
    expect(plain.out).not.toContain("\u202e");
    expect(plain.out).toContain("U+202E");
    const json = await inspect(["check", "-", "--json"], { readStdin: async () => text });
    expect(JSON.parse(json.out).recipe.title).toBe(title);
    expect(json.out).not.toContain("\u202e");
  });
  it("escapes control characters in read failures", async () => {
    const result = await inspect(["check", "missing\u001b[2J.yaml"], { readFile: () => { throw new Error("not found"); } });
    expect(result.err).not.toContain("\u001b");
    expect(result.err).toContain("U+001B");
  });
});

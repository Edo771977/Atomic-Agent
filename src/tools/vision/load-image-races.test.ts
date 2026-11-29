import { appendFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAiProvider } from "../../llm/provider/openai/openai-provider.js";
import { ToolRegistry } from "../tool-registry.js";
import { buildVisionDescribeTool } from "./describe.js";
import { loadImageFile, NotARegularFileError } from "./load-image.js";

const race = vi.hoisted(() => ({ afterStat: undefined as (() => void) | undefined, beforeRead: undefined as (() => void) | undefined,
  nonRegularAlias: false, failOpenEloop: false, reads: [] as string[], bytes: [] as Buffer[], opened: 0, closed: 0 }));
vi.mock("node:fs/promises", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  const afterStat = () => { const hook = race.afterStat; race.afterStat = undefined; hook?.(); };
  const beforeRead = () => { const hook = race.beforeRead; race.beforeRead = undefined; hook?.(); };
  return { ...fs,
    realpath: async (...args: Parameters<typeof fs.realpath>) => {
      if (race.nonRegularAlias) throw Object.assign(new Error("unresolvable pipe target"), { code: "ENOENT" });
      return fs.realpath(...args);
    },
    stat: async (...args: Parameters<typeof fs.stat>) => { if (race.nonRegularAlias) return { isFile: () => false }; const result = await fs.stat(...args); afterStat(); return result; },
    lstat: async (...args: Parameters<typeof fs.lstat>) => { const result = await fs.lstat(...args); afterStat(); return result; },
    readFile: async (...args: Parameters<typeof fs.readFile>) => {
      beforeRead(); race.reads.push(String(args[0])); const result = await fs.readFile(...args); race.bytes.push(Buffer.from(result)); return result;
    },
    open: async (...args: Parameters<typeof fs.open>) => {
      if (race.failOpenEloop) throw Object.assign(new Error("ELOOP: symbolic link at open"), { code: "ELOOP" });
      const file = await fs.open(...args); race.opened++;
      const read = file.readFile.bind(file); const readChunk = file.read.bind(file); const close = file.close.bind(file);
      vi.spyOn(file, "readFile").mockImplementation(async (...options) => {
        beforeRead(); race.reads.push(`fd:${file.fd}`); const result = await read(...options); race.bytes.push(Buffer.from(result)); return result;
      });
      vi.spyOn(file, "read").mockImplementation(async (...options) => {
        beforeRead(); race.reads.push(`fd:${file.fd}`); const result = await readChunk(...options);
        race.bytes.push(Buffer.from(new Uint8Array(result.buffer.buffer, result.buffer.byteOffset, result.bytesRead))); return result;
      });
      vi.spyOn(file, "close").mockImplementation(async () => { race.closed++; return close(); });
      return file;
    },
  };
});

describe("vision pins the admitted image file across path replacement", () => {
  let root: string;
  let work: string;
  let parent: string;
  let path: string;
  let outside: string;
  let registry: ToolRegistry;
  let sent: ReturnType<typeof vi.fn>;
  let beforeInvoke: (() => void) | undefined;
  const png = (text: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(text)]);
  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "vision-file-race-"))); work = join(root, "work"); parent = join(work, "images");
    outside = join(root, "outside"); mkdirSync(parent, { recursive: true }); mkdirSync(outside);
    path = join(parent, "image.png"); writeFileSync(path, png("ADMITTED")); writeFileSync(join(outside, "image.png"), png("OUTSIDE_PRIVATE"));
    race.nonRegularAlias = false; race.failOpenEloop = false; race.afterStat = undefined; race.beforeRead = undefined; race.reads = []; race.bytes = []; race.opened = 0; race.closed = 0; beforeInvoke = undefined;
    sent = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "picture" } }] }), { headers: { "content-type": "application/json" } }));
    const provider = new OpenAiProvider({ id: "local", baseUrl: "http://127.0.0.1:9000", defaultChatModel: "vision", apiKey: "", supportsVision: true, fetchImpl: sent as typeof fetch });
    registry = new ToolRegistry({ beforeInvoke: async () => { beforeInvoke?.(); } });
    registry.register(buildVisionDescribeTool({ provider, maxImageBytes: 1000, maxImagesPerCall: 1 }));
  });
  afterEach(() => {
    vi.restoreAllMocks(); expect(root.startsWith(join(realpathSync.native(tmpdir()), "vision-file-race-"))).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });
  const run = () => registry.invoke("vision.describe", { path, prompt: "describe" }, { sessionId: "race", workingDir: work, stepIndex: 0, signal: new AbortController().signal });
  const replaceFile = () => {
    renameSync(path, join(parent, "old.png"));
    // A hard-link replacement covers final-component identity on Windows,
    // where file symlinks require privileges; POSIX exercises O_NOFOLLOW too.
    if (process.platform === "win32") linkSync(join(outside, "image.png"), path);
    else symlinkSync(join(outside, "image.png"), path, "file");
  };
  const replaceParent = () => {
    renameSync(parent, join(work, "old-images"));
    symlinkSync(outside, parent, process.platform === "win32" ? "junction" : "dir");
  };

  it.each(["/dev/stdin", "/proc/self/fd/0"])("reports an existing nonregular alias %s as nonregular, not missing", async alias => {
    // realpath cannot name a pipe:[inode] target, but stat can identify the device.
    race.nonRegularAlias = true;
    const input = process.platform === "win32" ? join(work, alias.replaceAll("/", "-")) : alias;
    await expect(loadImageFile(input, work, { maxBytes: 1000 })).rejects.toBeInstanceOf(NotARegularFileError);
    expect(race.opened).toBe(0); expect(race.reads).toEqual([]);
  });

  it("normalizes O_NOFOLLOW ELOOP to an admitted path change", async () => {
    race.failOpenEloop = true;
    const result = await run();
    expect(result.status).toBe("error"); expect(result.summary).toContain("changed after read admission");
    expect(result.summary).not.toContain("ELOOP"); expect(sent).not.toHaveBeenCalled(); expect(race.reads).toEqual([]);
  });

  it("labels an initial oversize measurement as bytes on disk without reading", async () => {
    appendFileSync(path, Buffer.alloc(4000));
    const result = await run();
    expect(result.summary).toContain("bytes on disk"); expect(race.reads).toEqual([]); expect(sent).not.toHaveBeenCalled();
  });

  it.each(["before dispatch", "after admission"])("reports a missing image %s without inviting an empty retry", async timing => {
    if (timing === "before dispatch") rmSync(path);
    else beforeInvoke = () => rmSync(path);
    const result = await run();
    expect(result.status).toBe("error"); expect(result.summary).toContain("image file not found");
    expect(result.summary).not.toContain("retry with the current path");
    expect(result.details).toMatchObject({ reason: "image-file-not-found", retryable: false, path });
    expect(sent).not.toHaveBeenCalled(); expect(race.reads).toEqual([]); expect(race.closed).toBe(race.opened);
  });

  it.each(["file", "parent"])("refuses a %s swapped after stat before reading any bytes", async kind => {
    race.afterStat = kind === "file" ? replaceFile : replaceParent;
    const result = await run();
    expect(result.status).toBe("error"); expect(sent).not.toHaveBeenCalled(); expect(race.reads).toEqual([]);
    expect(race.closed).toBe(race.opened);
  });

  it("refuses a replacement between dispatch admission and image loading", async () => {
    beforeInvoke = replaceFile;
    expect((await run()).status).toBe("error"); expect(sent).not.toHaveBeenCalled(); expect(race.reads).toEqual([]);
    expect(race.closed).toBe(race.opened);
  });

  it("never follows a parent swapped immediately before the descriptor read", async () => {
    race.beforeRead = replaceParent;
    expect((await run()).status).toBe("error"); expect(sent).not.toHaveBeenCalled();
    expect(race.bytes.every(bytes => !bytes.includes("OUTSIDE_PRIVATE"))).toBe(true);
    expect(race.closed).toBe(race.opened);
  });

  it("reads at most maxImageBytes plus one even when the admitted file grows during reading", async () => {
    race.beforeRead = () => appendFileSync(path, Buffer.alloc(4000, 0x61));
    const result = await run();
    expect(result.status).toBe("error"); expect(result.summary).toContain("exceeds maxImageBytes=1000");
    expect(result.summary).toContain("1001 bytes read"); expect(result.summary).not.toContain("bytes on disk");
    expect(race.bytes.reduce((sum, bytes) => sum + bytes.byteLength, 0)).toBeLessThanOrEqual(1001);
    expect(sent).not.toHaveBeenCalled(); expect(race.closed).toBe(race.opened);
  });

  it("reads the unchanged admitted descriptor and closes it on success", async () => {
    expect((await run()).status).toBe("ok"); expect(sent).toHaveBeenCalledOnce();
    expect(race.opened).toBe(1); expect(race.closed).toBe(1); expect(race.reads[0]).toMatch(/^fd:/);
  });

  it("documents that a hard link already present at admission has no outside pathname to detect", async () => {
    const hard = join(work, "hard.png"); linkSync(join(outside, "image.png"), hard); path = hard;
    expect((await run()).status).toBe("ok"); expect(sent).toHaveBeenCalledOnce();
    expect(readFileSync(new URL("./README.md", import.meta.url), "utf8")).toMatch(/Hard links.*not detected/);
  });
});

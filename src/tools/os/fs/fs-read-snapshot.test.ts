import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFile, mkdtemp, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToolRegistry } from "../../tool-registry.js";
import { osFsReadTool } from "./fs-read.js";

// Keep real file descriptors and change the file just after the first
// block on each open. The optional writer below runs without this hook.
let afterBlock: (() => Promise<void>) | undefined;
vi.mock(import("node:fs/promises"), async original => {
  const fs = await original();
  return { ...fs, async open(...args: Parameters<typeof fs.open>) {
    const handle = await fs.open(...args);
    if (afterBlock) {
      const read = handle.read.bind(handle);
      vi.spyOn(handle, "read").mockImplementationOnce(async (...params) => {
        const result = await read(...params);
        await afterBlock?.();
        return result;
      });
    }
    return handle;
  } };
});

let dir: string;
let path: string;
let controller: AbortController;
const block = ("x".repeat(127) + "\n").repeat(2048);
const read = (offset = -1) => osFsReadTool.run({ path, offset }, {
  signal: controller.signal, workingDir: dir, sessionId: "test", stepIndex: 0,
});

beforeEach(async () => {
  controller = new AbortController();
  dir = await mkdtemp(join(tmpdir(), "read snapshot "));
  path = join(dir, "log.txt");
  await writeFile(path, block + "original\n");
});
afterEach(async () => {
  afterBlock = undefined;
  await rm(dir, { recursive: true, force: true });
});

it("stops at the initial EOF while a log grows", async () => {
  afterBlock = () => appendFile(path, "later\n");
  const result = await read();
  expect(result.summary).toBe("original");
  expect(result.details.size).toBe(block.length + 9);
});

it.each(["truncate", "replace", "edit", "edit and grow"])("retries after %s", async kind => {
  afterBlock = async () => {
    afterBlock = undefined;
    if (kind === "truncate") return writeFile(path, "fresh\n");
    if (kind === "replace") {
      await rename(path, path + ".old");
      return writeFile(path, "fresh\n");
    }
    await writeFile(path, block.replace(/^x/, "y") + (kind === "edit" ? "updated!\n" : "updated!\nmore\n"));
    await utimes(path, 1, 1);
  };
  const result = await read();
  expect(result.summary).toBe(kind === "edit" ? "updated!" : kind === "edit and grow" ? "more" : "fresh");
});

it("warns and returns the last text if edits never settle", async () => {
  let edits = 0;
  afterBlock = async () => {
    await writeFile(path, block + "version" + ++edits + "\n");
    await utimes(path, edits, edits);
  };
  const result = await read();
  expect(edits).toBe(3);
  expect(result.summary).toMatch(/File changed during reading.*\nversion3$/);
});

it("honors Stop even when a snapshot would be available", async () => {
  afterBlock = async () => controller.abort(new Error("stop now"));
  await expect(read()).rejects.toThrow("stop now");
});

it("masks multi-line environment and registry secrets before taking a page", async () => {
  const env = "environment-first\nenvironment-last";
  const value = "fixture-first\nfixture-last";
  vi.stubEnv("READ_TEST_SECRET", env);
  try {
    const registry = new ToolRegistry({ knownSecrets: () => [{ label: "fixture", value, exact: true }] });
    registry.register(osFsReadTool);
    await writeFile(path, block.slice(0, -10) + "\n" + env + "\n" + value + "\nend\n");
    for (const offset of [-5, -4, -3, -2, -1]) {
      const result = await registry.invoke("os.fs.read", { path, offset, limit: 1 }, {
        workingDir: dir, signal: controller.signal, sessionId: "test", stepIndex: 0,
      });
      expect(result.summary).not.toMatch(/environment-|fixture-|first|last/);
      if (offset === -1) expect(result.summary).toBe("end");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it.runIf(process.env.ATOMIC_AGENT_READ_GROWTH_TEST === "1")("tails a log written by another process", async () => {
  await writeFile(path, block.repeat(20));
  const writer = spawn(process.execPath, ["-e", [
    "const fs = require('node:fs');",
    "let n = 0;",
    "setInterval(() => {",
    "  fs.appendFileSync(process.argv[1], 'event ' + ++n + '\\n');",
    "  if (n === 50) process.stdout.write('ready');",
    "}, 1);",
  ].join("\n"), path], { windowsHide: true });
  const done = once(writer, "exit");
  try {
    await once(writer.stdout, "data");
    let first = 0;
    let last = 0;
    for (let i = 0; i < 5; i++) {
      const lines = (await read(-50)).summary.split("\n");
      last = Number(lines.at(-1)?.slice(6));
      if (!i) first = last;
      expect(lines).toEqual(Array.from({ length: 50 }, (_, j) => "event " + (last - 49 + j)));
    }
    expect(last).toBeGreaterThan(first);
  } finally {
    writer.kill();
    await done;
  }
});

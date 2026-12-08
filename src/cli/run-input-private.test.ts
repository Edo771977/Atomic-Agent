import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MAX_RUN_PROMPT_BYTES, readRunPromptStdin } from "./run-prompt-input.js";

it("refuses a real native FIFO/named pipe before reading private content", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prompt-fifo-private-"));
  const pipe = process.platform === "win32" ? `\\\\.\\pipe\\atomic-prompt-${process.pid}-${Date.now()}` : join(dir, "input.fifo");
  let connected = false;
  const server = process.platform === "win32" ? createServer(socket => {
    connected = true;
    socket.on("error", () => {}); // The refusing client closes before a write completes.
    socket.end("FIFO_PRIVATE_SENTINEL");
  }) : undefined;
  try {
    if (server) await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(pipe, resolve); });
    else execFileSync("mkfifo", [pipe]);
    const source = `import {readRunPromptFile} from './src/cli/run-prompt-input.ts';try{console.log(readRunPromptFile(process.argv[1]));process.exitCode=1;}catch{console.log('regular-file-required');process.exitCode=17;}`;
    const result = await new Promise<{ code: string | number | undefined; stdout: string; stderr: string }>(resolve => {
      execFile(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source, pipe], { cwd: process.cwd(), timeout: 60_000 },
        (error, stdout, stderr) => resolve({ code: error?.code ?? undefined, stdout, stderr }));
    });
    expect(result.code).toBe(17);
    expect(result.stdout.trim()).toBe("regular-file-required");
    expect(result.stderr).toBe("");
    if (server) expect(connected).toBe(true);
  } finally {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});

it("keeps split UTF-8 stdin in memory and closes an oversized iterator", async () => {
  const text = "private \u00e9 input";
  const bytes = Buffer.from(text);
  async function* split() { yield bytes.subarray(0, 9); yield bytes.subarray(9); }
  expect(await readRunPromptStdin(split())).toBe(text);
  let closed = false;
  async function* oversized() {
    try { yield Buffer.alloc(MAX_RUN_PROMPT_BYTES); yield Buffer.from("x"); }
    finally { closed = true; }
  }
  await expect(readRunPromptStdin(oversized())).rejects.toThrow(/4 MiB/);
  expect(closed).toBe(true);
});

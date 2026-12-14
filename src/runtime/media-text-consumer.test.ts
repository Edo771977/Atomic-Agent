import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../approval/approval-gate.js";
import { runMediaProcess } from "../tools/os/media-text/media-text-process.js";
import { createMediaTextConsumer, resolveTesseract } from "./media-text-consumer.js";

vi.mock("node:fs/promises", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, open: vi.fn(fs.open) };
});
vi.mock("../config/windows-acl.js", () => ({
  hasOwnerOnlyWindowsDirectoryAcl: () => true,
  restrictWindowsDirectoryAcl: () => true,
}));
vi.mock("../tools/audio/whisper-binary.js", () => ({
  resolveWhisperBinary: () => ({ found: true, path: "whisper-fixture", source: "path" }),
  resolveFfmpegBinary: () => ({ found: false, reason: "WAV requires no conversion" }),
}));
vi.mock("../tools/os/media-text/media-text-process.js", () => ({ runMediaProcess: vi.fn() }));

let root: string, project: string, state: string;
const audio = "ordinary.wav";
const bytes = Buffer.from("RIFF fixture");

beforeEach(async () => {
  vi.clearAllMocks();
  root = await mkdtemp(join(tmpdir(), "atomic-media-layout-"));
  project = join(root, "project");
  state = join(root, ".atomic-agent");
  const model = join(state, "fixture.bin");
  await Promise.all([mkdir(project), mkdir(state)]);
  await Promise.all([writeFile(join(project, audio), bytes), writeFile(model, "model fixture")]);
  vi.stubEnv("ATOMIC_AGENT_WHISPER_MODEL", model);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

function execute(workingDir: string, path: string) {
  const emit = vi.fn((request: ApprovalRequest) => {
    gate.resolve({ approvalId: request.approvalId, approved: true });
  });
  const gate = new ApprovalGate({ emit });
  const checkRead = vi.fn(async () => null);
  const consumer = createMediaTextConsumer({
    stateDir: state,
    localModelsDataDir: join(state, "models"),
    approvals: gate,
    checkRead,
    readRoots: ctx => [ctx.workingDir],
    protectedInputs: () => [],
    knownSecrets: () => [],
    offline: () => true,
  });
  const result = consumer.execute(path, {
    workingDir, sessionId: "ordinary", stepIndex: 0, signal: new AbortController().signal,
  });
  return { result, emit, checkRead };
}

it("refuses a project containing the agent state before file admission or consent", async () => {
  const { result, emit, checkRead } = execute(root, join("project", audio));
  await expect(result).resolves.toMatchObject({
    status: "ask-human",
    reason: "Avvia da una cartella di progetto: la directory di stato dell’agente è nella cartella di lavoro.",
  });
  expect(emit).not.toHaveBeenCalled();
  expect(checkRead).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  expect(runMediaProcess).not.toHaveBeenCalled();
  expect(await readdir(state)).toEqual(["fixture.bin"]);
});

it("admits a project beside the agent state and removes the private copy after processing", async () => {
  vi.mocked(runMediaProcess).mockImplementation(async (_command, _args, options) => {
    expect(await readFile(join(options.cwd!, "input.wav"))).toEqual(bytes);
    return { code: 0, stdout: "ordinary transcript", stderr: "" };
  });
  const { result, emit, checkRead } = execute(project, audio);
  await expect(result).resolves.toMatchObject({ status: "ok", file: audio, text: expect.stringContaining("ordinary transcript") });
  expect(emit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tool: "media-text.file" }));
  expect(checkRead).toHaveBeenCalled();
  expect(open).toHaveBeenCalledOnce();
  expect(runMediaProcess).toHaveBeenCalledOnce();
  expect(await readdir(state)).toEqual(["fixture.bin"]);
});

it("OCR ignores a fake Tesseract in the agent state before consent and continues searching PATH", async () => {
  const name = process.platform === "win32" ? "tesseract.exe" : "tesseract";
  const privateBin = join(state, "bin"), installed = join(root, "installed");
  for (const dir of [privateBin, installed]) {
    await mkdir(dir);
    await writeFile(join(dir, name), "fixture", { mode: 0o700 });
  }
  vi.stubEnv("PATH", privateBin);
  await writeFile(join(project, "scan.jpg"), "fixture");
  const { result, emit } = execute(project, "scan.jpg");
  await expect(result).resolves.toMatchObject({ status: "ask-human", reason: expect.stringMatching(/installa.*Tesseract/i) });
  expect(emit).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  expect(runMediaProcess).not.toHaveBeenCalled();
  vi.stubEnv("PATH", [privateBin, installed].join(delimiter));
  expect(resolveTesseract(project, state)).toBe(realpathSync.native(join(installed, name)));
});

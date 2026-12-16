/** Real local engines, external recordings or synthetic inputs, simulated approval, session and attachment. */
import { AsyncLocalStorage } from "node:async_hooks";
import { execFileSync, spawnSync, type ChildProcess } from "node:child_process";
import { channel } from "node:diagnostics_channel";
import { copyFile, readFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, it, vi } from "vitest";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import * as configs from "../../../config/index.js";
import { attachLocalTranscript, splitLocalTranscript } from "../../../mentions/local-transcript.js";
import { createRuntimeMediaTextConsumer } from "../../../runtime/composition/runtime-tool-catalog.js";
import { createRuntimeTurnService, prepareRuntimeTurnState, type RuntimeTurnDependencies } from "../../../runtime/composition/runtime-turn-service.js";
import { TurnController } from "../../../runtime/turn-controller.js";
import { createEmptySessionState } from "../../../session/index.js";
import { isWrappedUntrusted } from "../../untrusted-text.js";

const enabled = process.platform === "linux" && process.env.ATOMIC_AGENT_MEDIA_TEXT_E2E === "1"
  && process.env.ATOMIC_AGENT_MEDIA_TEXT_SPEECH === "1";
const phrases = [
  { voice: "it", phrase: "Buongiorno a tutti oggi parliamo del nostro progetto in italiano" },
  { voice: "en-us", phrase: "Good morning everyone today we are talking about our new project" },
];

function wordErrorRate(reference: string, transcript: string, characters = false) {
  const words = (s: string) => s.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const units = (s: string) => characters ? Array.from(words(s).join("")) : words(s);
  const expected = units(reference), actual = units(transcript);
  expect(expected.length).toBeGreaterThan(0);
  let distance = Array.from({ length: actual.length + 1 }, (_, i) => i);
  for (const [i, word] of expected.entries()) {
    const next = [i + 1];
    for (const [j, heard] of actual.entries()) {
      next.push(Math.min(next[j]! + 1, distance[j + 1]! + 1, distance[j]! + Number(word !== heard)));
    }
    distance = next;
  }
  return distance[actual.length]! / expected.length;
}

// Observe real child lifetimes without substituting spawn or polling the process table.
async function observe(run: (signal: AbortSignal) => Promise<unknown>, cancelAfterMs?: number) {
  const controller = new AbortController();
  const children: ChildProcess[] = [];
  const events = channel("child_process");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = 0, elapsed = 0;
  const listener = (event: unknown) => {
    const child = (event as { process: ChildProcess }).process;
    child.once("spawn", () => {
      children.push(child);
      if (!child.spawnargs.includes("-nt")) return;
      started = performance.now();
      child.once("close", () => { elapsed = performance.now() - started; });
      if (cancelAfterMs !== undefined) timer = setTimeout(() => controller.abort(), cancelAfterMs);
    });
  };
  events.subscribe(listener);
  const start = performance.now();
  try {
    const pending = run(controller.signal);
    if (cancelAfterMs === undefined) await pending;
    else await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const total = performance.now() - start;
    expect(children.map(child => basename(child.spawnfile))).toEqual(["ffmpeg", "whisper-cli"]);
    expect(elapsed).toBeGreaterThan(0);
    if (cancelAfterMs !== undefined) expect(children[1]!.signalCode).toBe("SIGKILL");
    for (const child of children) expect(() => process.kill(child.pid!, 0)).toThrow(/ESRCH/);
    return { elapsed, total };
  } finally {
    clearTimeout(timer);
    events.unsubscribe(listener);
  }
}

const italianModel = process.env.ATOMIC_AGENT_WHISPER_MODEL_IT?.trim();
if (enabled && !italianModel) {
  console.info("NON ESEGUITA la prova italiana: impostare ATOMIC_AGENT_WHISPER_MODEL_IT con un modello multilingue adeguato.");
}

const rounds = Array.from({ length: 20 }, (_, i) => i + 1);
for (const { voice, phrase } of phrases) {
  const italian = voice === "it";
  it.runIf(enabled && (!italian || !!italianModel)).each(rounds)(
    `Linux speech and cancellation, ${voice}, round %i`, async round => {
      if (italian) vi.stubEnv("ATOMIC_AGENT_WHISPER_MODEL", italianModel);
      try {
        await checkSpeech(voice, phrase, round);
      } finally {
        if (italian) vi.unstubAllEnvs();
      }
    }, 120_000);
}

async function checkSpeech(voice: string, phrase: string, round: number) {
  expect(process.env.ATOMIC_AGENT_WHISPER_MODEL?.trim()).toBeTruthy();
  const root = await mkdtemp(join(tmpdir(), "atomic-speech-"));
  const project = join(root, "project"), scratch = join(root, "private");
  const config = configs.loadConfig();
  config.tools.mediaText = { enabled: true };
  config.paths.stateDir = scratch;
  config.paths.localModelsDataDir = join(root, "models");
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(config);
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    await mkdir(project);
    await mkdir(scratch, { mode: 0o700 });
    const { dispatchSlashCommand } = await import("../../../tui/commands/slash-command-handler.js");
    const gate = new ApprovalGate({ level: 5, emit: req => {
      gate.resolve({ approvalId: req.approvalId, approved: req.tool === "media-text.file" });
    } });
    const row = createEmptySessionState({ id: "speech", workingDir: project });
    const store = { load: () => row, beginTurn: () => true, releaseTurn: () => true, save: vi.fn() };
    const service = createRuntimeTurnService(config, {
      mediaTextConsumer: () => createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []),
      scenarioApprovals: gate,
      sessions: { sessionStore: store, turnContext: new AsyncLocalStorage(), turnRequests: new Map() },
      execution: { turnController: new TurnController() }, inference: {}, traces: {}, telemetry: {},
      state: prepareRuntimeTurnState(), lifecycle: { isShutdown: () => false }, logger: {},
    } as unknown as RuntimeTurnDependencies);
    const file = voice + ".wav";
    execFileSync("espeak-ng", ["-v", voice, "-s", "145", "-w", join(project, file), phrase]);
    const run = (signal: AbortSignal) => service.runMediaText(row, file, signal);
    const publish = vi.fn();
    const timing = await observe(signal => run(signal).then(publish));
    const result = publish.mock.calls[0]![0];
    expect(result).toMatchObject({ status: "ok", mode: "locale", file, untrusted: true, incomplete: false });
    const lines = result.text.split("\n");
    expect(isWrappedUntrusted(lines.slice(1).join("\n"), "EXTERNAL CONTENT")).toBe(true);
    const text = lines.slice(2, -1).join(" ");
    const wer = wordErrorRate(phrase, text);
    expect(await readdir(scratch)).toEqual([]);
    expect(dispatchSlashCommand("/media-text attach").mediaTextAttachment).toBe("attach");
    const message = attachLocalTranscript("Summarize.", result.file, result.text);
    const split = splitLocalTranscript(message);
    expect(split).toMatchObject({ typed: "Summarize.", source: "a local audio transcription" });
    expect(split?.attachment).toContain(text);
    await observe(signal => run(signal).then(publish), timing.elapsed / 2);
    expect(await readdir(scratch)).toEqual([]);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(store.save).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    console.info("speech", JSON.stringify({ round, voice, wer, ms: timing.total }));
    expect.soft(wer).toBeLessThanOrEqual(0.30);
  } finally {
    fetch.mockRestore();
    live.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
}

// Keep the original synthetic comparison independent of the human corpus.
const recordings = process.env.ATOMIC_AGENT_MEDIA_TEXT_RECORDINGS_DIR;
function detectLanguage(binary: string, model: string, file: string) {
  // The consumer uses -np. Run the same detector separately, outside the timer.
  const probe = spawnSync(binary, ["-m", model, "-f", file, "-l", "auto", "-nt", "-dl"],
    { encoding: "utf8", windowsHide: true, timeout: 30_000 });
  expect(probe.status).toBe(0);
  const detected = /auto-detected language: ([a-z]{2,3})\b/.exec(probe.stderr)?.[1];
  expect(detected).toBeDefined();
  return detected;
}

const speechDir = process.env.ATOMIC_AGENT_MEDIA_TEXT_SPEECH_DIR;
const compare = ["linux", "win32"].includes(process.platform) && !!italianModel &&
  process.env.ATOMIC_AGENT_MEDIA_TEXT_E2E === "1" && process.env.ATOMIC_AGENT_MEDIA_TEXT_SPEECH === "1";
for (const [code, synthetic] of [
  ["it", "Buongiorno a tutti oggi parliamo del nostro progetto in italiano"],
  ["fr", "Bonjour à tous nous parlons de notre nouveau projet en français"],
  ["it", null], ["fr", null], ["de", null],
] as const) {
  const directory = synthetic ? speechDir : recordings;
  const title = synthetic ? "speech comparison " : "human speech ";
  it.runIf(compare && !!directory).each(rounds)(title + code + " round %i", async round => {
    const root = await mkdtemp(join(tmpdir(), "atomic-compare-"));
    const project = join(root, "project with spaces"), scratch = join(root, "private"), file = code + ".wav";
    const config = configs.loadConfig();
    config.tools.mediaText = { enabled: true };
    config.paths.stateDir = scratch;
    config.paths.localModelsDataDir = join(root, "models");
    const gate = new ApprovalGate({ level: 5, emit: req => {
      gate.resolve({ approvalId: req.approvalId, approved: req.tool === "media-text.file" });
    } });
    const children: ChildProcess[] = [];
    const listener = (event: unknown) => { children.push((event as { process: ChildProcess }).process); };
    const events = channel("child_process");
    const fetch = vi.spyOn(globalThis, "fetch");
    vi.stubEnv("ATOMIC_AGENT_WHISPER_MODEL", italianModel);
    events.subscribe(listener);
    try {
      await mkdir(project);
      await mkdir(scratch, { mode: 0o700 });
      await copyFile(join(directory!, file), join(project, file));
      const reference = synthetic ?? await readFile(join(directory!, code + ".txt"), "utf8");
      const consumer = createRuntimeMediaTextConsumer(config, { approvals: gate, approvalRequired: true }, () => []);
      for (const language of round % 2 ? [undefined, code] : [code, undefined]) {
        children.length = 0;
        const start = performance.now();
        const result = await consumer.execute(file, { sessionId: "speech", workingDir: project, stepIndex: 0, signal: new AbortController().signal }, language);
        const ms = performance.now() - start;
        expect(result, result.reason).toMatchObject({ status: "ok", untrusted: true, incomplete: false });
        expect(result.audioLanguage).toBe(language);
        const argv = children.filter(child => child.spawnargs.includes("-nt")).map(child => child.spawnargs);
        expect(argv).toHaveLength(1);
        expect(argv[0]![argv[0]!.indexOf("-l") + 1]).toBe(language ?? "auto");
        for (const child of children) {
          expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
          if (child.pid) expect(() => process.kill(child.pid!, 0)).toThrow();
        }
        expect(await readdir(scratch)).toEqual([]);
        expect(fetch).not.toHaveBeenCalled();
        const transcript = result.text!.split("\n").slice(2, -1).join(" ");
        expect(transcript.trim()).not.toBe("");
        const wer = wordErrorRate(reference, transcript);
        const cer = wordErrorRate(reference, transcript, true);
        const detected = !synthetic && !language
          ? detectLanguage(argv[0]![0]!, italianModel!, join(project, file)) : undefined;
        console.info("SPEECH-METRIC " + JSON.stringify({ code, round, language: language ?? "auto", detected, wer, cer, ms }));
      }
    } finally {
      events.unsubscribe(listener);
      fetch.mockRestore();
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);
}

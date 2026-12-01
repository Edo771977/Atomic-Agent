import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isInside } from "../../approval/fanout-scope.js";
import { activePolicy } from "../../policy/policy-active.js";
import { policyCallAsks, policyCallRefusal } from "../../policy/policy-enforce.js";
import { resolveUserPath } from "../os/expand-home.js";
import { readAdmittedFile } from "../read-scope/read-admitted-file.js";
import { findStateSecretReads, type StateSecrets } from "../read-scope/state-secrets.js";

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_SECONDS = 30 * 60;

export interface DiarizeAdmission {
  cwd: string;
  scope: "working-dir" | "unrestricted";
  secrets: StateSecrets;
  signal: AbortSignal;
  maxBytes?: number;
  maxSeconds?: number;
}

function checkWav(bytes: Buffer, maxSeconds: number): void {
  const invalid = () => new Error("Expected a complete mono 16 kHz, 16-bit PCM WAV within the duration limit");
  if (bytes.length < 44 || bytes.toString("latin1", 0, 4) !== "RIFF" ||
      bytes.toString("latin1", 8, 12) !== "WAVE" || bytes.readUInt32LE(4) !== bytes.length - 8) throw invalid();
  let pcm = false, samples = 0, chunks = 0, offset = 12;
  while (offset + 8 <= bytes.length) {
    if (++chunks > 1024) throw invalid();
    const id = bytes.toString("latin1", offset, offset + 4), size = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (offset + size > bytes.length) throw invalid();
    if (id === "fmt ") {
      if (pcm || size < 16 || bytes.readUInt16LE(offset) !== 1 || bytes.readUInt16LE(offset + 2) !== 1 ||
          bytes.readUInt32LE(offset + 4) !== 16000 || bytes.readUInt32LE(offset + 8) !== 32000 ||
          bytes.readUInt16LE(offset + 12) !== 2 || bytes.readUInt16LE(offset + 14) !== 16) throw invalid();
      pcm = true;
    } else if (id === "data") {
      if (!pcm || samples || !size || size % 2 !== 0 || size > maxSeconds * 32000) throw invalid();
      samples = size / 2;
    }
    offset += size + (size % 2);
  }
  if (offset !== bytes.length || !samples) throw invalid();
}

/** The engine opens a private snapshot, so a change of the original path cannot redirect its read. */
export async function prepareDiarizeRecording(input: string, admission: DiarizeAdmission) {
  admission.signal.throwIfAborted();
  const lexical = resolveUserPath(input, admission.cwd);
  const target = await realpath(lexical);
  if (admission.scope === "working-dir" && !isInside(await realpath(admission.cwd), target)) throw new Error("Recording outside the working directory");
  const policy = activePolicy();
  for (const path of new Set([lexical, target])) {
    const args = { path };
    if (policyCallRefusal(policy, "audio.transcribe", args, admission.cwd) || policyCallAsks(policy, "audio.transcribe", args, undefined, admission.cwd) ||
        findStateSecretReads("audio.transcribe", args, { workingDir: admission.cwd }, admission.secrets).length) throw new Error("Protected recording");
  }
  const bytes = await readAdmittedFile(target, Math.min(MAX_BYTES, admission.maxBytes ?? MAX_BYTES), admission.signal);
  checkWav(bytes, Math.min(MAX_SECONDS, admission.maxSeconds ?? MAX_SECONDS));
  const folder = await mkdtemp(join(tmpdir(), "atomic-diarize-"));
  const path = join(folder, "recording.wav");
  const release = () => rm(folder, { force: true, recursive: true });
  try {
    await writeFile(path, bytes, { flag: "wx", mode: 0o600, signal: admission.signal });
    return { path, release };
  } catch (error) { await release(); throw error; }
}

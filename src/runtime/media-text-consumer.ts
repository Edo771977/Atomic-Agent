/** Host-only composition. Transcript text returns directly to the owning frontend. */
import { stripVTControlCharacters } from "node:util";
import type { ApprovalGate } from "../approval/approval-gate.js";
import { isOfflineNetwork } from "../llm/offline-network.js";
import { resolveFfmpegBinary, resolveWhisperBinary } from "../tools/audio/whisper-binary.js";
import { managedWhisperBinary } from "../tools/audio/whisper-release.js";
import { isWhisperModelDownloadOrigin, resolveWhisperModel, whisperModelsDir } from "../tools/audio/whisper-models.js";
import { consumeMediaText, type MediaTextConsumerResult } from "../tools/os/media-text/media-text-consumer.js";
import type { ReadTargetCheck } from "../tools/read-scope/confine-reads.js";
import type { ToolContext } from "../tools/tool-registry.js";
import { maskToolOutputText } from "../tools/tool-output-secrets.js";
import type { KnownSecret } from "../error-reporting/secret-detector.js";
import { mediaTextDirectories, removeOldMediaModelStages } from "./media-text-directories.js";

interface Dependencies {
  stateDir: string;
  localModelsDataDir: string;
  approvals: ApprovalGate;
  checkRead: ReadTargetCheck;
  readRoots(ctx: ToolContext): readonly string[];
  protectedInputs(ctx: ToolContext): readonly string[];
  knownSecrets(): readonly KnownSecret[];
  offline(): boolean;
}

export const mediaTextUnavailable = (reason: string): MediaTextConsumerResult => ({
  status: "ask-human", mode: "locale", untrusted: true, incomplete: true, reason,
});

export function createMediaTextConsumer(deps: Dependencies) {
  return {
    async execute(path: string, ctx: ToolContext): Promise<MediaTextConsumerResult> {
      const models = whisperModelsDir(deps.localModelsDataDir);
      const directories = mediaTextDirectories(deps.stateDir, models, ctx.workingDir, ctx.signal);
      let result: MediaTextConsumerResult;
      try {
        if (await directories.stateIsInsideProject()) {
          return mediaTextUnavailable("Avvia da una cartella di progetto: la directory di stato dell’agente è nella cartella di lavoro.");
        }
        await removeOldMediaModelStages(models, ctx.workingDir, ctx.signal);
        result = await consumeMediaText(path, ctx, {
          approvals: deps.approvals,
          checkRead: deps.checkRead,
          readRoots: () => deps.readRoots(ctx),
          protectedInputs: () => deps.protectedInputs(ctx),
          maskOutput: text => maskToolOutputText(stripVTControlCharacters(text)
            .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ""), deps.knownSecrets()),
          privateTemp: { path: deps.stateDir, prepare: directories.prepare, verify: directories.verify },
          prepareDownload: directories.prepareDownload,
          resolveModel: () => resolveWhisperModel(deps.localModelsDataDir, undefined),
          resolveBinaries: () => {
            const whisper = resolveWhisperBinary({}, managedWhisperBinary(deps.localModelsDataDir));
            const ffmpeg = resolveFfmpegBinary();
            return { whisper: whisper.found ? whisper.path : null, ffmpeg: ffmpeg.found ? ffmpeg.path : null };
          },
          networkAllowed: () => !deps.offline() && !isOfflineNetwork(),
          allowedDownloadOrigin: isWhisperModelDownloadOrigin,
        });
      } catch {
        result = mediaTextUnavailable("Preparazione non verificabile: scegli un normale file audio o chiedi assistenza alla persona.");
      }
      try { await directories.clean(); }
      catch { return mediaTextUnavailable("Pulizia della copia privata non riuscita: chiedi assistenza alla persona."); }
      ctx.signal.throwIfAborted();
      return result;
    },
  };
}

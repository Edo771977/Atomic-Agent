/** Host-only composition. Transcript text returns directly to the owning frontend. */
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { insideMediaRoot } from "../tools/os/media-text/media-text-admission.js";
import { mediaLanguageError } from "../tools/os/media-text/media-text-languages.js";
import { mediaKindForPath } from "../tools/os/media-text/media-text.js";
import { stripVTControlCharacters } from "node:util";
import type { ApprovalGate } from "../approval/approval-gate.js";
import { isOfflineNetwork } from "../llm/offline-network.js";
import { resolveFfmpegBinary, resolveWhisperBinary } from "../tools/audio/whisper-binary.js";
import { managedWhisperBinary } from "../tools/audio/whisper-release.js";
import { isWhisperModelDownloadOrigin, resolveWhisperModel, whisperModelsDir } from "../tools/audio/whisper-models.js";
import { consumeMediaText, type MediaTextConsumerDependencies, type MediaTextConsumerResult } from "../tools/os/media-text/media-text-consumer.js";
import type { ReadTargetCheck } from "../tools/read-scope/confine-reads.js";
import type { ToolContext } from "../tools/tool-registry.js";
import { maskToolOutputText } from "../tools/tool-output-secrets.js";
import type { KnownSecret } from "../error-reporting/secret-detector.js";
import { mediaTextDirectories, removeOldMediaModelStages } from "./media-text-directories.js";

/** Read-only discovery. Never execute PATH entries relative to the project,
 * a project or agent state binary, a Windows command wrapper or a UNC candidate. */
export function resolveTesseract(project: string, stateDir: string): string | null {
  const excluded = [project, stateDir, realpathSync.native(project), realpathSync.native(stateDir)];
  const blocked = (path: string) => excluded.some(root => insideMediaRoot(root, path));
  const local = (path: string) => process.platform === "win32" ? /^[a-z]:[\\/]/i.test(path) : isAbsolute(path);
  const name = process.platform === "win32" ? "tesseract.exe" : "tesseract";
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!local(dir) || blocked(dir)) continue;
    try {
      const directory = realpathSync.native(dir);
      if (!local(directory) || blocked(directory)) continue;
      const binary = realpathSync.native(join(directory, name));
      if (!local(binary) || blocked(binary) || !statSync(binary).isFile()) continue;
      accessSync(binary, constants.X_OK);
      return binary;
    } catch { /* Continue with the next installed candidate. */ }
  }
  return null;
}

interface Dependencies {
  vision?: () => MediaTextConsumerDependencies["vision"];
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
    async execute(path: string, ctx: ToolContext, languages?: string, engine?: "vision"): Promise<MediaTextConsumerResult> {
      const vision = engine === "vision" ? deps.vision?.() : undefined;
      if (engine === "vision") {
        if (!vision) return mediaTextUnavailable("visione locale non configurata");
        if (languages !== undefined || !/\.(png|jpe?g)$/i.test(path)) return mediaTextUnavailable("Scegli un PNG o JPEG senza --lang.");
      }
      // Reject before directory probes and audio staging maintenance.
      if (languages !== undefined) {
        const error = mediaLanguageError(path, languages);
        if (error) return mediaTextUnavailable(error);
      }
      if (vision) {
        const file = (path: string) => {
          try { return isAbsolute(path) && statSync(path).isFile(); } catch { return false; }
        };
        if (!file(vision.modelPath) || !file(vision.mmprojPath))
          return mediaTextUnavailable("Indica i file locali 4 B Q4_K_M e mmproj Q8_0 in tools.mediaText.vision.");
        if (!file(join(deps.localModelsDataDir, "vision", "b13494", process.platform === "win32" ? "llama-server.exe" : "llama-server")))
          return mediaTextUnavailable("Inserisci il server e le librerie in vision/b13494 nella cartella dei modelli locali.");
      }
      const models = whisperModelsDir(deps.localModelsDataDir);
      const directories = mediaTextDirectories(deps.stateDir, models, ctx.workingDir, ctx.signal);
      let result: MediaTextConsumerResult;
      try {
        if (await directories.stateIsInsideProject()) {
          return mediaTextUnavailable("Avvia da una cartella di progetto: la directory di stato dell’agente è nella cartella di lavoro.");
        }
        if (mediaKindForPath(path) === "audio") await removeOldMediaModelStages(models, ctx.workingDir, ctx.signal);
        result = await consumeMediaText(path, ctx, {
          approvals: deps.approvals, vision, visionCurrent: () => {
            const now = deps.vision?.();
            return !!now && now.modelPath === vision?.modelPath && now.mmprojPath === vision?.mmprojPath;
          },
          checkRead: deps.checkRead,
          readRoots: () => deps.readRoots(ctx),
          protectedInputs: () => deps.protectedInputs(ctx),
          maskOutput: text => maskToolOutputText(stripVTControlCharacters(text)
            .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ""), deps.knownSecrets()),
          privateTemp: { path: deps.stateDir, prepare: directories.prepare, verify: directories.verify },
          prepareDownload: directories.prepareDownload,
          resolveModel: () => resolveWhisperModel(deps.localModelsDataDir, undefined),
          resolveTesseract: () => resolveTesseract(ctx.workingDir, deps.stateDir),
          resolveBinaries: () => {
            const whisper = resolveWhisperBinary({}, managedWhisperBinary(deps.localModelsDataDir));
            const ffmpeg = resolveFfmpegBinary();
            return { whisper: whisper.found ? whisper.path : null, ffmpeg: ffmpeg.found ? ffmpeg.path : null };
          },
          networkAllowed: () => !deps.offline() && !isOfflineNetwork(),
          allowedDownloadOrigin: isWhisperModelDownloadOrigin,
        }, languages, engine);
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

/** Host API for local transcription of one explicitly selected audio file. */
import { lstat, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, win32 } from "node:path";
import type { ApprovalGate } from "../../../approval/approval-gate.js";
import { withApprovalPresentation } from "../../../approval/approval-presentation.js";
import { requireApproval } from "../../../approval/dangerous-tool.js";
import { cleanTranscript, ffmpegToWavArgs, readableWithoutFfmpeg, whisperCliArgs } from "../../audio/whisper-args.js";
import type { ModelResolution } from "../../audio/whisper-models.js";
import type { ToolContext } from "../../tool-registry.js";
import { frameUntrustedText } from "../../untrusted-tool-output.js";
import { admitMediaFile, insideMediaRoot, MediaFileTooLargeError, readMediaDescriptor, type MediaAdmissionDependencies } from "./media-text-admission.js";
import { downloadMediaModel, MEDIA_MODEL_BYTES } from "./media-text-download.js";
import { runMediaProcess } from "./media-text-process.js";
import { mediaKindForPath } from "./media-text.js";

type Context = Pick<ToolContext, "sessionId" | "workingDir" | "signal" | "stepIndex">;
export interface MediaTextConsumerDependencies extends MediaAdmissionDependencies {
  approvals: ApprovalGate;
  maskOutput: (text: string) => string;
  /** Existing host folder, canonicalized before use. Verify attests both audio
   * request folders and sibling model staging folders; Windows requires ACL checks. */
  privateTemp: {
    path: string;
    /** A caller may create the private root lazily after both consents. */
    prepare?: () => Promise<string>;
    verify: (path: string) => Promise<boolean>;
  };
  /** Creates the destination only after the separate download consent. */
  prepareDownload?: () => Promise<void>;
  resolveModel: () => ModelResolution | Promise<ModelResolution>;
  /** Lookup only: never install a binary as a side effect. */
  resolveBinaries: () => { whisper: string | null; ffmpeg: string | null };
  networkAllowed: () => boolean;
  allowedDownloadOrigin: (url: string) => boolean;
}
export interface MediaTextConsumerResult {
  status: "ok" | "ask-human";
  mode: "locale";
  untrusted: true;
  file?: string;
  text?: string;
  incomplete: boolean;
  reason?: string;
}
const PROCESS_MS = 120_000, CONSENT_MS = 300_000, OUTPUT_BYTES = 16 * 1024;
const demuxers: Readonly<Record<string, string>> = { ".wav": "wav", ".mp3": "mp3", ".m4a": "mov", ".aac": "aac", ".ogg": "ogg",
  ".oga": "ogg", ".opus": "ogg", ".flac": "flac", ".webm": "matroska", ".mp4": "mov", ".mov": "mov", ".mkv": "matroska", ".wma": "asf", ".amr": "amr" };
const recovery = "Scegli un file audio più corto o un modello già installato, oppure torna alla persona.";
const ask = (reason = recovery): MediaTextConsumerResult => ({ status: "ask-human", mode: "locale", untrusted: true, incomplete: true, reason });

async function consent(deps: MediaTextConsumerDependencies, ctx: Context, kind: "file" | "download", preview: string, resource: string): Promise<void> {
  const expiry = new AbortController(); const timer = setTimeout(() => expiry.abort(), CONSENT_MS);
  const signal = AbortSignal.any([ctx.signal, expiry.signal]);
  try {
    await withApprovalPresentation({ captureMask: () => deps.maskOutput, beginWait: () => () => {} }, () => requireApproval(
      { approvals: deps.approvals, approvalRequired: true }, {
        sessionId: ctx.sessionId, tool: `media-text.${kind}`, category: "other", askEveryLevel: true,
        reason: kind === "file" ? "Trascrivere un solo file audio locale" : "Scaricare il modello locale con consenso distinto",
        preview, affectedResources: [resource], workdir: ctx.workingDir,
      }, signal, true));
    signal.throwIfAborted();
  } finally { clearTimeout(timer); }
}

function boundedText(masked: string): { text: string; incomplete: boolean } {
  const lines = cleanTranscript(masked).split("\n"), kept: string[] = [];
  let text = frameUntrustedText("", "audio locale");
  for (const line of lines) {
    const next = frameUntrustedText([...kept, line].join("\n"), "audio locale");
    if (Buffer.byteLength(next) > OUTPUT_BYTES) return { text, incomplete: true };
    kept.push(line); text = next;
  }
  return { text, incomplete: false };
}

/** One human-selected relative file and one request; never persists a transcript. */
export async function consumeMediaText(path: string, ctx: Context, deps: MediaTextConsumerDependencies): Promise<MediaTextConsumerResult> {
  if (typeof deps?.maskOutput !== "function") return ask();
  // The real read guard may itself ask for a protected-state/policy decision.
  // Presentation therefore covers the entire request, not just our two prompts.
  return withApprovalPresentation({ captureMask: () => deps.maskOutput, beginWait: () => () => {} }, () => consumeSelectedMedia(path, ctx, deps));
}

async function consumeSelectedMedia(path: string, ctx: Context, deps: MediaTextConsumerDependencies): Promise<MediaTextConsumerResult> {
  let folder: string | undefined, timer: ReturnType<typeof setTimeout> | undefined, processingDeadline: number | undefined;
  let phase: "ammissione" | "consenso" | "modello" | "download" | "copia" | "elaborazione" = "ammissione";
  try {
    ctx.signal.throwIfAborted();
    if (!deps || ![deps.checkRead, deps.readRoots, deps.protectedInputs, deps.maskOutput, deps.resolveModel, deps.resolveBinaries,
      deps.networkAllowed, deps.allowedDownloadOrigin, deps.privateTemp?.verify].every(fn => typeof fn === "function") || !deps.approvals?.request) return ask();
    if (typeof path !== "string" || !path || path.length > 32768 || isAbsolute(path) || win32.isAbsolute(path) || /[\x00-\x1f]/.test(path) ||
        (process.platform === "win32" && (path.includes(":") || path.split(/[\\/]/).some(part => part !== "." && part !== ".." && /[. ]$/.test(part))))) return ask();
    const kind = mediaKindForPath(path);
    if (kind === "image") return ask("le immagini arriveranno in una fase successiva");
    if (kind !== "audio") return ask("Scegli un file audio supportato relativo al progetto.");
    const name = resolve(ctx.workingDir, path), pin = await admitMediaFile(name, ctx, deps);
    const binaries = deps.resolveBinaries(); ctx.signal.throwIfAborted();
    if (!binaries.whisper) return ask("Motore locale non disponibile: installa whisper.cpp e torna alla persona.");
    if (!binaries.ffmpeg && !readableWithoutFfmpeg(path)) return ask("Conversione locale non disponibile: scegli un WAV oppure installa ffmpeg.");
    phase = "consenso";
    await consent(deps, ctx, "file", `${relative(ctx.workingDir, name)}\n${pin.info.size} byte\nDurata massima 120 s\ntrascrizione su questo computer, nessun invio al provider`, name);
    phase = "ammissione";
    await admitMediaFile(name, ctx, deps, pin);
    phase = "modello";
    const model = await deps.resolveModel(); ctx.signal.throwIfAborted();
    if (model.kind === "error") return ask();
    if (model.kind === "download") {
      if (!deps.networkAllowed() || !deps.allowedDownloadOrigin(model.url) || !Number.isSafeInteger(model.model.sizeBytes) ||
          model.model.sizeBytes <= 0 || model.model.sizeBytes > MEDIA_MODEL_BYTES || !/^[a-f0-9]{64}$/.test(model.model.sha256)) return ask();
      phase = "consenso";
      await consent(deps, ctx, "download", `${model.url}\n${model.model.sizeBytes} byte\nSHA-256 ${model.model.sha256}\nLimiti: 512 MiB, 10 minuti. Scegli un modello installato per evitare il download.`, model.url);
      phase = "ammissione";
      await admitMediaFile(name, ctx, deps, pin);
      if (!deps.networkAllowed() || !deps.allowedDownloadOrigin(model.url)) return ask();
    }
    phase = "copia";
    const tempPath = deps.privateTemp.prepare ? await deps.privateTemp.prepare() : deps.privateTemp.path;
    if (!isAbsolute(tempPath)) return ask();
    const privateRoot = await realpath(tempPath);
    if (insideMediaRoot(await realpath(ctx.workingDir), privateRoot) || !(await lstat(privateRoot)).isDirectory() || !(await deps.privateTemp.verify(privateRoot))) return ask();
    folder = await mkdtemp(join(privateRoot, "media-request-"));
    if (!(await deps.privateTemp.verify(folder))) return ask();
    phase = "download";
    ctx.signal.throwIfAborted();
    if (model.kind === "download") await deps.prepareDownload?.();
    const modelPath = model.kind === "ready" ? model.path : await downloadMediaModel(model, ctx.signal, deps, ctx.workingDir, directory => deps.privateTemp.verify(directory));
    phase = "ammissione";
    await admitMediaFile(name, ctx, deps, pin);
    const deadline = new AbortController(); timer = setTimeout(() => deadline.abort(), PROCESS_MS);
    processingDeadline = performance.now() + PROCESS_MS;
    const signal = AbortSignal.any([ctx.signal, deadline.signal]), processing = { ...ctx, signal };
    const checkProcessing = (): void => { if (performance.now() >= processingDeadline!) deadline.abort(); signal.throwIfAborted(); };
    phase = "copia";
    const bytes = await readMediaDescriptor(pin, processing, deps); checkProcessing();
    const copy = join(folder, `input${extname(path).toLowerCase()}`);
    await writeFile(copy, bytes, { flag: "wx", mode: 0o600, signal });
    bytes.fill(0); checkProcessing();
    phase = "elaborazione";
    let wav = copy;
    if (binaries.ffmpeg) {
      wav = join(folder, "converted.wav");
      const format = demuxers[extname(path).toLowerCase()]; if (!format) return ask();
      const args = ffmpegToWavArgs(copy, wav);
      // Do not autodetect playlist/concat inputs. MOV external tracks are disabled
      // explicitly even on engines whose defaults might differ.
      args.splice(args.indexOf("-i"), 0, "-protocol_whitelist", "file", "-f", format,
        ...(format === "mov" ? ["-enable_drefs", "0", "-use_absolute_path", "0"] : []));
      args.splice(args.length - 1, 0, "-fs", String(25 * 1024 * 1024), "-f", "wav", "-sn", "-dn");
      const conversion = await runMediaProcess(binaries.ffmpeg, args, { signal, timeoutMs: Math.max(1, processingDeadline - performance.now()), cwd: folder });
      checkProcessing(); if (conversion.code !== 0) return ask("Elaborazione locale non riuscita: scegli un altro file audio o torna alla persona.");
      const converted = await lstat(wav);
      if (!converted.isFile() || converted.size >= 25 * 1024 * 1024) return ask();
    }
    checkProcessing();
    const result = await runMediaProcess(binaries.whisper, whisperCliArgs({ model: modelPath, wav, language: "auto" }), { signal, timeoutMs: Math.max(1, processingDeadline - performance.now()), cwd: folder });
    checkProcessing(); if (result.code !== 0) return ask("Elaborazione locale non riuscita: scegli un altro file audio o torna alla persona.");
    const output = boundedText(deps.maskOutput(result.stdout)); checkProcessing();
    const safeFile = deps.maskOutput(relative(ctx.workingDir, name).replaceAll("\\", "/"));
    return { status: output.incomplete ? "ask-human" : "ok", mode: "locale", untrusted: true, file: safeFile,
      ...output, ...(output.incomplete ? { reason: "Testo incompleto: scegli un file più corto." } : {}) };
  } catch (error) {
    if (ctx.signal.aborted) return ask("Richiesta annullata: torna alla persona per una nuova scelta.");
    if (processingDeadline !== undefined && performance.now() >= processingDeadline) return ask("Limite di elaborazione di 120 s raggiunto: scegli un file più corto.");
    if (error instanceof MediaFileTooLargeError) return ask("File troppo grande per il limite di 25 MiB: scegline uno più corto.");
    const reasons = {
      ammissione: "Ammissione del file non verificabile o file cambiato: scegli un normale audio nelle radici della sessione.",
      consenso: "Consenso non ottenuto o scaduto: torna alla persona per una nuova scelta.",
      modello: "Modello locale non disponibile: scegli un modello già installato o torna alla persona.",
      download: "Download del modello non verificato o interrotto: scegli un modello già installato o torna alla persona.",
      copia: "Copia privata o identità del file non verificabile: scegli un altro audio o torna alla persona.",
      elaborazione: "Elaborazione locale non riuscita: scegli un altro file audio o torna alla persona.",
    };
    return ask(reasons[phase]);
  }
  finally {
    if (timer !== undefined) clearTimeout(timer);
    // Cleanup failures are reported with fixed text, never an external pathname/error.
    if (folder !== undefined) {
      try { await rm(folder, { recursive: true, force: true }); }
      catch { return ask("Pulizia della copia privata non riuscita: chiedi assistenza alla persona."); }
    }
    if (ctx.signal.aborted) return ask("Richiesta annullata: torna alla persona per una nuova scelta.");
    if (processingDeadline !== undefined && performance.now() >= processingDeadline) return ask("Limite di elaborazione di 120 s raggiunto: scegli un file più corto.");
  }
}

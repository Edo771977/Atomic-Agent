/** Host API for local transcription or OCR of one explicitly selected file. */
import { constants } from "node:fs";
import { lstat, open, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, win32 } from "node:path";
import type { ApprovalGate } from "../../../approval/approval-gate.js";
import { withApprovalPresentation } from "../../../approval/approval-presentation.js";
import { requireApproval } from "../../../approval/dangerous-tool.js";
import { cleanTranscript, ffmpegToWavArgs, readableWithoutFfmpeg, whisperCliArgs } from "../../audio/whisper-args.js";
import { whisperModelById, type ModelResolution } from "../../audio/whisper-models.js";
import type { ToolContext } from "../../tool-registry.js";
import { frameUntrustedText } from "../../untrusted-tool-output.js";
import { deceptiveMediaName, inspectTessdata, admitMediaFile, insideMediaRoot, MediaFileTooLargeError, readMediaDescriptor, type MediaAdmissionDependencies } from "./media-text-admission.js";
import { downloadMediaModel, MEDIA_MODEL_BYTES } from "./media-text-download.js";
import { runMediaProcess } from "./media-text-process.js";
import { IMAGE_BYTES, IMAGE_MS, inspectImage, installOcr, smallerImage } from "./media-text-image.js";
import { mediaLanguageError } from "./media-text-languages.js";
import { mediaKindForPath } from "./media-text.js";

type Context = Pick<ToolContext, "sessionId" | "workingDir" | "signal" | "stepIndex">;
export interface MediaTextConsumerDependencies extends MediaAdmissionDependencies {
  visionCurrent?: () => boolean;
  vision?: { modelPath: string; mmprojPath: string };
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
  resolveTesseract?: () => string | null;
  resolveBinaries: () => { whisper: string | null; ffmpeg: string | null };
  networkAllowed: () => boolean;
  allowedDownloadOrigin: (url: string) => boolean;
}
export interface MediaTextConsumerResult {
  status: "ok" | "ask-human";
  mode: "locale";
  untrusted: true;
  file?: string;
  vision?: true;
  audioLanguage?: string;
  image?: { width: number; height: number; languages: string };
  text?: string;
  incomplete: boolean;
  reason?: string;
}
const PROCESS_MS = 120_000, CONSENT_MS = 300_000, OUTPUT_BYTES = 16 * 1024;
const demuxers: Readonly<Record<string, string>> = { ".wav": "wav", ".mp3": "mp3", ".m4a": "mov", ".aac": "aac", ".ogg": "ogg",
  ".oga": "ogg", ".opus": "ogg", ".flac": "flac", ".webm": "matroska", ".mp4": "mov", ".mov": "mov", ".mkv": "matroska", ".wma": "asf", ".amr": "amr" };
const recovery = "Scegli un file audio più corto o un modello già installato, oppure torna alla persona.";
const ask = (reason = recovery): MediaTextConsumerResult => ({ status: "ask-human", mode: "locale", untrusted: true, incomplete: true, reason });

const cantoneseHelp = "Per yue seleziona large-v3-turbo già installato dal catalogo (100 lingue) e riprova.";

// whisper.cpp b5454 reads GGML magic then hparams.n_vocab. Never infer
// language support from a filename or read the weights into memory.
async function modelVocabulary(path: string): Promise<number | undefined> {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) return undefined;
      const header = Buffer.alloc(8);
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      if (bytesRead === header.length && header.readUInt32LE(0) === 0x67676d6c) return header.readInt32LE(4);
    } finally { await file.close(); }
  } catch { return undefined; }
}

async function consent(deps: MediaTextConsumerDependencies, ctx: Context, kind: "file" | "download", preview: string, resource: string, image = false): Promise<void> {
  const expiry = new AbortController(); const timer = setTimeout(() => expiry.abort(), CONSENT_MS);
  const signal = AbortSignal.any([ctx.signal, expiry.signal]);
  try {
    await withApprovalPresentation({ captureMask: () => deps.maskOutput, beginWait: () => () => {} }, () => requireApproval(
      { approvals: deps.approvals, approvalRequired: true }, {
        sessionId: ctx.sessionId, tool: `media-text.${kind}`, category: "other", askEveryLevel: true,
        reason: image ? "Estrarre il testo di una sola immagine locale" : kind === "file" ? "Trascrivere un solo file audio locale" : "Scaricare il modello locale con consenso distinto",
        preview, affectedResources: [resource], workdir: ctx.workingDir,
      }, signal, true));
    signal.throwIfAborted();
  } finally { clearTimeout(timer); }
}

function boundedText(masked: string, source = "audio locale"): { text: string; incomplete: boolean } {
  const lines = cleanTranscript(masked).split("\n"), kept: string[] = [];
  let text = frameUntrustedText("", source);
  for (const line of lines) {
    const next = frameUntrustedText([...kept, line].join("\n"), source);
    if (Buffer.byteLength(next) > OUTPUT_BYTES) return { text, incomplete: true };
    kept.push(line); text = next;
  }
  return { text, incomplete: false };
}

/** One human-selected relative file and one request; never persists a transcript. */
export async function consumeMediaText(path: string, ctx: Context, deps: MediaTextConsumerDependencies, requested?: string, engine?: "vision"): Promise<MediaTextConsumerResult> {
  if (engine === "vision" && process.platform === "win32" && process.arch === "arm64")
    return ask("La visione locale richiede Windows x64. Scegli --engine ocr.");
  if (engine === "vision" && !deps.vision) return ask("visione locale non configurata");
  if (engine === "vision" && (requested !== undefined || !/\.(png|jpe?g)$/i.test(path))) return ask("Scegli un PNG o JPEG senza --lang.");
  if (typeof path === "string" && deceptiveMediaName(path)) return ask("Nome non verificabile. Scegli un file senza caratteri di controllo o invisibili.");
  if (requested !== undefined) {
    const error = mediaLanguageError(path, requested);
    if (error) return ask(error);
  }
  if (typeof deps?.maskOutput !== "function") return ask();
  // The real read guard may itself ask for a protected-state/policy decision.
  // Presentation therefore covers the entire request, not just our two prompts.
  let warning: string | undefined;
  const result = await withApprovalPresentation({ captureMask: () => deps.maskOutput, beginWait: () => () => {} }, () => consumeSelectedMedia(path, ctx, deps, note => { warning = note; }, requested, engine));
  return warning ? { ...result, reason: [warning, result.reason].filter(Boolean).join(" ") } : result;
}

async function consumeSelectedMedia(path: string, ctx: Context, deps: MediaTextConsumerDependencies, warn: (note: string) => void, requested?: string, engine?: "vision"): Promise<MediaTextConsumerResult> {
  const ext = typeof path === "string" ? extname(path).toLowerCase() : "";
  const image = [".png", ".jpg", ".jpeg"].includes(ext);
  const timeout = image ? IMAGE_MS : PROCESS_MS;
  const timedOut = () => ask(image ? "Limite di elaborazione di 30 s raggiunto. Scegli un’immagine più piccola." :
    "Limite di elaborazione di 120 s raggiunto: scegli un file più corto.");
  let folder: string | undefined, timer: ReturnType<typeof setTimeout> | undefined, processingDeadline: number | undefined;
  let phase: "ammissione" | "consenso" | "modello" | "download" | "copia" | "elaborazione" = "ammissione";
  try {
    ctx.signal.throwIfAborted();
    if (!deps || ![deps.checkRead, deps.readRoots, deps.protectedInputs, deps.maskOutput, deps.resolveModel, deps.resolveBinaries,
      deps.networkAllowed, deps.allowedDownloadOrigin, deps.privateTemp?.verify].every(fn => typeof fn === "function") || !deps.approvals?.request) return ask();
    if (typeof path !== "string" || !path || path.length > 32768 || isAbsolute(path) || win32.isAbsolute(path) || /[\x00-\x1f]/.test(path) ||
        (process.platform === "win32" && (path.includes(":") || path.split(/[\\/]/).some(part => part !== "." && part !== ".." && /[. ]$/.test(part))))) return ask();
    const kind = mediaKindForPath(path);
    if (!image && kind !== "audio") return ask("Formato non ancora supportato. Scegli un file audio supportato o un’immagine PNG o JPEG statica.");
    // Metadata only. Even the read guard can prompt, so check availability first.
    const codec = engine === "vision" ? await import("./vision-codec.js")
      .then(module => module.loadVisionCodec()).catch(() => undefined) : undefined;
    if (engine === "vision" && (!codec || typeof codec.loadImage !== "function" || typeof codec.createCanvas !== "function")) {
      return ask("decodificatore immagini non disponibile. Installa il componente o scegli --engine ocr.");
    }
    const binary = image ? deps.resolveTesseract?.() : undefined;
    if (!engine && image && (!binary || !isAbsolute(binary))) return ask(installOcr);
    // On 99-language models the token for yue is the translation token.
    // Check before even a read guard can prompt, then recheck after consent.
    let cantonese: Extract<ModelResolution, { kind: "ready" }> | undefined;
    if (!image && requested === "yue") {
      phase = "modello";
      const candidate = await deps.resolveModel();
      ctx.signal.throwIfAborted();
      if (candidate.kind !== "ready" || whisperModelById(candidate.label)?.id !== "large-v3-turbo" ||
          await modelVocabulary(candidate.path) !== 51866) return ask(cantoneseHelp);
      cantonese = candidate;
      phase = "ammissione";
    }
    const name = resolve(ctx.workingDir, path);
    const pin = await admitMediaFile(name, ctx, deps, undefined, image ? IMAGE_BYTES : undefined);
    if (engine === "vision" && deps.vision) {
      const { runVision } = await import("./vision-command.js");
      phase = "consenso";
      return await runVision(pin, ctx, deps, deps.vision, codec!, binary, async preview => {
        await consent(deps, ctx, "file", preview, name, true);
        phase = "elaborazione";
      });
    }
    let binaries: ReturnType<MediaTextConsumerDependencies["resolveBinaries"]> | undefined;
    let model: Exclude<ModelResolution, { kind: "error" }> | undefined;
    const configured = image ? process.env.TESSDATA_PREFIX : undefined;
    const prefix = configured?.trim() ? configured : undefined;
    if (image) {
      phase = "consenso";
      // Exact dimensions and installed languages require a read and a process.
      // Neither is permitted until this one-shot decision is affirmative.
      await consent(deps, ctx, "file", [
        relative(ctx.workingDir, name), pin.info.size + " byte",
        "Massimo 8192 pixel per lato, 20 megapixel, 30 s",
        requested ? "Lingue richieste " + requested + ". Risoluzione e lingue verificate dopo il consenso." :
          "Lingue ita+eng o la sola disponibile. Risoluzione e lingue verificate dopo il consenso.",
        ...(prefix !== undefined ? ["Userò una cartella dati personalizzata se supera i controlli dopo il consenso."] : []),
        "testo estratto su questo computer, nessun invio al provider",
      ].join("\n"), name, true);
      phase = "ammissione";
      await admitMediaFile(name, ctx, deps, pin);
    } else {
      binaries = deps.resolveBinaries(); ctx.signal.throwIfAborted();
      if (!binaries.whisper) return ask("Motore locale non disponibile: installa whisper.cpp e torna alla persona.");
      if (!binaries.ffmpeg && !readableWithoutFfmpeg(path)) return ask("Conversione locale non disponibile: scegli un WAV oppure installa ffmpeg.");
      phase = "consenso";
      await consent(deps, ctx, "file", `${relative(ctx.workingDir, name)}\n${pin.info.size} byte\nDurata massima 120 s\n${requested ? "Lingua audio " + requested + "\n" : ""}trascrizione su questo computer, nessun invio al provider`, name);
      phase = "ammissione";
      await admitMediaFile(name, ctx, deps, pin);
      phase = "modello";
      const resolution = cantonese ?? await deps.resolveModel(); ctx.signal.throwIfAborted();
      if (resolution.kind === "error") return ask();
      if (requested && requested !== "en" && resolution.kind === "ready") {
        const vocab = await modelVocabulary(resolution.path);
        ctx.signal.throwIfAborted();
        if (requested === "yue" && vocab !== 51866) return ask(cantoneseHelp);
        if (vocab !== 51865 && vocab !== 51866)
          return ask("Modello solo inglese o non verificabile. Scegli un modello multilingue e riprova.");
      }
      model = resolution;
      if (model.kind === "download") {
        if (!deps.networkAllowed() || !deps.allowedDownloadOrigin(model.url) || !Number.isSafeInteger(model.model.sizeBytes) ||
            model.model.sizeBytes <= 0 || model.model.sizeBytes > MEDIA_MODEL_BYTES || !/^[a-f0-9]{64}$/.test(model.model.sha256)) return ask();
        phase = "consenso";
        await consent(deps, ctx, "download", `${model.url}\n${model.model.sizeBytes} byte\nSHA-256 ${model.model.sha256}\nLimiti: 512 MiB, 10 minuti. Scegli un modello installato per evitare il download.`, model.url);
        phase = "ammissione";
        await admitMediaFile(name, ctx, deps, pin);
        if (!deps.networkAllowed() || !deps.allowedDownloadOrigin(model.url)) return ask();
      }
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
    let modelPath: string | undefined;
    if (model) {
      if (model.kind === "download") await deps.prepareDownload?.();
      modelPath = model.kind === "ready" ? model.path : await downloadMediaModel(model, ctx.signal, deps, ctx.workingDir, directory => deps.privateTemp.verify(directory));
    }
    phase = "ammissione";
    await admitMediaFile(name, ctx, deps, pin);
    const deadline = new AbortController(); timer = setTimeout(() => deadline.abort(), timeout);
    processingDeadline = performance.now() + timeout;
    const signal = AbortSignal.any([ctx.signal, deadline.signal]), processing = { ...ctx, signal };
    const checkProcessing = (): void => { if (performance.now() >= processingDeadline!) deadline.abort(); signal.throwIfAborted(); };
    phase = "copia";
    const copy = join(folder, `input${ext}`);
    const data = prefix === undefined ? undefined : await inspectTessdata(prefix, processing, deps, deps.privateTemp.path, requested);
    if (data?.warning) warn(data.warning);
    const runOcr = async (binary: string, args: string[]) => {
      checkProcessing();
      const result = await runMediaProcess(binary, args, {
        cwd: folder, signal, requireLanguages: true, timeoutMs: Math.max(1, processingDeadline! - performance.now()),
        env: { OMP_THREAD_LIMIT: "1", LANG: "C", ...(data?.directory ? { TESSDATA_PREFIX: data.directory } : {}),
          ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}) },
      });
      checkProcessing();
      return result;
    };
    const inventory = async (binary: string) => {
      const result = await runOcr(binary, ["--list-langs"]);
      return result.code === 0 ? new Set(result.stdout.split(/\r?\n/).map(line => line.trim())) : undefined;
    };
    // Only explicit requests probe before opening the descriptor. The default
    // path still checks the primary image before any process starts.
    if (requested && binary) {
      const installed = await inventory(binary);
      if (!installed) return ask("Inventario OCR non verificabile. Controlla Tesseract e riprova.");
      const missing = requested.split("+").find(code => !installed.has(code));
      if (missing) return ask("Lingua OCR " + missing + (data?.directory ? " assente nella cartella personalizzata." : " assente nella cartella predefinita.") + " Installala a mano seguendo la guida docs/user/local-opt-in-tools.md e riprova.");
    }
    const bytes = await readMediaDescriptor(pin, processing, deps);
    let dimensions: ReturnType<typeof inspectImage> | undefined;
    try {
      checkProcessing();
      dimensions = image ? inspectImage(bytes, ext) : undefined;
      if (typeof dimensions === "string") return ask(dimensions);
      const input = dimensions ? bytes.subarray(0, dimensions.end) : bytes;
      await writeFile(copy, input, { flag: "wx", mode: 0o600, signal });
    } finally { bytes.fill(0); }
    checkProcessing();
    phase = "elaborazione";
    let stdout: string, info: MediaTextConsumerResult["image"];
    if (dimensions && binary) {
      let languages = requested;
      if (languages === undefined) {
        const installed = await inventory(binary);
        languages = ["ita", "eng"].filter(lang => installed?.has(lang)).join("+");
        if (!languages) return ask(installOcr);
      }
      const result = await runOcr(binary, [copy, "stdout", "-l", languages]);
      if (result.code !== 0 || !result.stdout.trim()) return ask(requested
        ? "Testo non verificabile. Scegli un’immagine più nitida o controlla i dati Tesseract per " + requested + "."
        : "Testo non verificabile. Scegli un’immagine più nitida o reinstalla i dati ita e eng di Tesseract.");
      info = { width: dimensions.width, height: dimensions.height, languages };
      stdout = result.stdout;
    } else {
      if (!binaries?.whisper || modelPath === undefined) return ask();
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
      const result = await runMediaProcess(binaries.whisper, whisperCliArgs({ model: modelPath, wav, language: requested ?? "auto" }), { signal, timeoutMs: Math.max(1, processingDeadline - performance.now()), cwd: folder });
      checkProcessing(); if (result.code !== 0) return ask("Elaborazione locale non riuscita: scegli un altro file audio o torna alla persona.");
      stdout = result.stdout;
    }
    const output = boundedText(deps.maskOutput(stdout), info ? "immagine locale" : "audio locale"); checkProcessing();
    const safeFile = deps.maskOutput(relative(ctx.workingDir, name).replaceAll("\\", "/"));
    return { status: output.incomplete ? "ask-human" : "ok", mode: "locale", untrusted: true, file: safeFile,
      ...output, ...(info ? { image: info } : requested ? { audioLanguage: deps.maskOutput(requested) } : {}), ...(output.incomplete ? { reason: info ? "Testo incompleto. Scegli un’immagine con meno testo." : "Testo incompleto: scegli un file più corto." } : {}) };
  } catch (error) {
    if (ctx.signal.aborted) return ask("Richiesta annullata: torna alla persona per una nuova scelta.");
    if (processingDeadline !== undefined && performance.now() >= processingDeadline) return timedOut();
    if (error instanceof MediaFileTooLargeError) return ask(engine === "vision" ? "File troppo grande, massimo 10 MiB." : image ? smallerImage : "File troppo grande per il limite di 25 MiB: scegline uno più corto.");
    const reasons = {
      ammissione: "Ammissione del file non verificabile o file cambiato: scegli un normale audio nelle radici della sessione.",
      consenso: "Consenso non ottenuto o scaduto: torna alla persona per una nuova scelta.",
      modello: "Modello locale non disponibile: scegli un modello già installato o torna alla persona.",
      download: "Download del modello non verificato o interrotto: scegli un modello già installato o torna alla persona.",
      copia: "Copia privata o identità del file non verificabile: scegli un altro audio o torna alla persona.",
      elaborazione: "Elaborazione locale non riuscita: scegli un altro file audio o torna alla persona.",
    };
    if (image && phase !== "consenso") return ask("Immagine o elaborazione non verificabile. Scegli un’immagine del progetto o controlla Tesseract.");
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
    if (processingDeadline !== undefined && performance.now() >= processingDeadline) return timedOut();
  }
}

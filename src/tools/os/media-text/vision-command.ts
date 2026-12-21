import { loadVisionCodec } from "./vision-codec.js";
import { extname, isAbsolute, relative } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { ToolContext } from "../../tool-registry.js";
import { frameUntrustedText } from "../../untrusted-tool-output.js";
import { admitMediaFile, inspectTessdata, readMediaDescriptor, type MediaAdmission } from "./media-text-admission.js";
import type { MediaTextConsumerDependencies, MediaTextConsumerResult } from "./media-text-consumer.js";
import { primaryImage, IMAGE_BYTES } from "./media-text-image.js";
import { runMediaProcess } from "./media-text-process.js";
import { openLocalVision } from "./vision/transcribe.js";

type Context = Pick<ToolContext, "sessionId" | "workingDir" | "signal" | "stepIndex">;
type Files = NonNullable<MediaTextConsumerDependencies["vision"]>;
const review = "Riprova, ritaglia l’immagine o scegli esplicitamente --engine ocr.";
const ask = (why: string): MediaTextConsumerResult => ({
  status: "ask-human", mode: "locale", untrusted: true, incomplete: true, reason: why + " " + review,
});
const failures = {
  identity: "Identità non verificata. Controlla la coppia 4 B Q4_K_M e mmproj Q8_0 e i file in vision/b13494.",
  unavailable: "Visione indisponibile. Verifica i pesi e il proiettore configurati, il server e le librerie in vision/b13494 nella cartella dei modelli locali.",
  busy: "Visione locale già occupata. Attendi la chiusura.",
  limits: "Risposta troncata o limite superato. Testo da rivedere.",
  timeout: "Tempo di 60 s esaurito.",
  malformed: "Risposta non verificabile.",
  "not-local": "Destinazione locale non autorizzata. Verifica le impostazioni del progetto.",
  capability: "Visione non abilitata o non disponibile.",
};
function refused(result: { reason: keyof typeof failures; detail?: string }) {
  if (result.reason === "limits" && result.detail === "memoria video insufficiente")
    return ask("Memoria video insufficiente. Libera spazio sulla GPU. La chat resta attiva.");
  if (result.reason === "unavailable" &&
      (result.detail === "Serve /usr/bin/setpriv (util-linux)." ||
       result.detail === "La visione locale su Windows richiede Node con FFI (verificato con 26.13.1 x64).")) return ask(result.detail);
  // The host can report only these fixed messages. Never echo arbitrary errors.
  if (result.reason === "identity" && result.detail && [
    "cartella non protetta",
    "permessi di gruppo non verificabili: usa chmod g-w sulle cartelle del modello",
    "cartella non protetta: scrivibile da altri utenti (chmod go-w)",
    "cartella di proprietà di un altro utente",
    "file estranei nella cartella del binario",
    "libreria diversa dall’elenco ammesso",
  ].includes(result.detail)) return ask(result.detail + ".");
  return ask(failures[result.reason]);
}

type Codec = Awaited<ReturnType<typeof loadVisionCodec>>;
function primary(bytes: Buffer, ext: string) {
  if (bytes.length > IMAGE_BYTES) return "File troppo grande, massimo 10 MiB.";
  const shape = primaryImage(bytes, ext);
  if (!shape?.width || !shape.height) return "Immagine in formato non ammesso. Scegli PNG o JPEG statico.";
  if (shape.end > 8 * 1024 * 1024) return "Immagine principale troppo grande, massimo 8 MiB.";
  if (shape.width * shape.height > 20_000_000) return "Troppi megapixel, massimo 20 000 000 pixel.";
  if (Math.max(shape.width, shape.height) > 8192) return "Lato massimo di 8192 pixel superato.";
  return { shape, input: bytes.subarray(0, shape.end) };
}

export async function visionPixels(bytes: Buffer, ext: string) {
  const photo = primary(bytes, ext);
  if (typeof photo === "string") throw Error(photo);
  return recode(photo, await loadVisionCodec());
}

async function recode({shape, input}: Exclude<ReturnType<typeof primary>, string>, {loadImage, createCanvas}: Codec) {
  const image = await loadImage(input);
  if (!(image.width === shape.width && image.height === shape.height) &&
      !(image.width === shape.height && image.height === shape.width)) throw Error("dimensions");
  const ratio = Math.min(1, 1600 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * ratio));
  const height = Math.max(1, Math.round(image.height * ratio));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const png = await canvas.encode("png");
  try {
    const chunks = [png.subarray(0, 8)];
    for (let at = 8; at < png.length;) {
      const end = at + png.readUInt32BE(at) + 12;
      if (["IHDR", "IDAT", "IEND"].includes(png.toString("ascii", at + 4, at + 8))) chunks.push(png.subarray(at, end));
      at = end;
    }
    return Buffer.concat(chunks);
  } finally { png.fill(0); }
}

const clean = (text: string) => stripVTControlCharacters(text.replace(/\r\n/g, "\n"))
  .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

export function visionFrame(masked: string) {
  const lines = clean(masked).trim().split(/\n|\u2028|\u2029/u).map(line => "│ " + line);
  const frame = (n: number) => frameUntrustedText(lines.slice(0, n).join("\n"), "immagine locale");
  let low = 0, high = lines.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(frame(mid)) <= 16384) low = mid;
    else high = mid - 1;
  }
  return { text: frame(low), incomplete: low !== lines.length };
}

async function checkOcr(binary: string, bytes: Buffer, ctx: Context, deps: MediaTextConsumerDependencies, deadline: number) {
  const until = Math.min(deadline, Date.now() + 30_000);
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(Math.max(0, until - Date.now()))]);
  const cwd = deps.privateTemp.prepare ? await deps.privateTemp.prepare() : deps.privateTemp.path;
  if (!await deps.privateTemp.verify(cwd) || deps.resolveTesseract?.() !== binary) return;
  const prefix = process.env.TESSDATA_PREFIX;
  const data = prefix?.trim() ? await inspectTessdata(prefix, { ...ctx, signal }, deps, deps.privateTemp.path) : undefined;
  const run = async (args: string[], input?: Buffer) => {
    signal.throwIfAborted();
    if (Date.now() >= until) return;
    const result = await runMediaProcess(binary, args, {
      signal, cwd, input, requireLanguages: true, timeoutMs: until - Date.now(),
      env: { OMP_THREAD_LIMIT: "1", LANG: "C", ...(data?.directory && { TESSDATA_PREFIX: data.directory }),
        ...(process.platform === "win32" && process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
    });
    if (result.code === 0 && !signal.aborted && Date.now() < until) return result.stdout.trim();
  };
  const inventory = new Set((await run(["--list-langs"]))?.split(/\r?\n/).map(s => s.trim()));
  const languages = ["ita", "eng"].filter(code => inventory.has(code)).join("+");
  if (languages) return run(["stdin", "stdout", "-l", languages], bytes);
}

const digits = (s: string) => JSON.stringify((s.match(/\p{Nd}+/gu) ?? []).sort());

export async function runVision(pin: MediaAdmission, ctx: Context, deps: MediaTextConsumerDependencies,
  files: Files, codec: Codec, binary: string | null | undefined, consent: (preview: string) => Promise<void>): Promise<MediaTextConsumerResult> {
  const file = relative(ctx.workingDir, pin.name);
  const ocr = binary && isAbsolute(binary) ? binary : undefined;
  await consent([
    file, pin.info.size + " byte", "PNG o JPEG statico, file entro 10 MiB, immagine principale entro 8 MiB e 20 000 000 pixel, 8192 pixel per lato. Dati in coda esclusi.",
    "Ricodifica senza metadati fino a 1600 px. Se ridotta, i caratteri piccoli possono perdersi, valuta un ritaglio manuale.",
    "Profilo 4 B Q4_K_M e mmproj Q8_0, processo locale dedicato su questo computer, 60 s dal consenso.",
    "Servono circa 7,3 GiB di VRAM. La chat non viene fermata.",
    "Nessun invio al provider della chat. Il testo resta nella vista transitoria e va allegato a mano.",
    ...(ocr ? ["Tesseract controllerà anche l’immagine principale in memoria, ita+eng o la sola lingua disponibile."] : []),
  ].join("\n"));
  const deadline = Date.now() + 60_000;
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(60_000)]);
  const active = { ...ctx, signal };
  const check = () => {
    signal.throwIfAborted();
    if (Date.now() >= deadline || deps.visionCurrent?.() === false) throw Error("expired");
  };
  let bytes: Buffer | undefined, pixels: Buffer | undefined;
  try {
    await admitMediaFile(pin.name, active, deps, pin);
    check();
    bytes = await readMediaDescriptor(pin, active, deps);
    check();
    const photo = primary(bytes, extname(pin.name).toLowerCase());
    if (typeof photo === "string") return ask(photo);
    try { pixels = await recode(photo, codec); }
    catch { return ask("Immagine non leggibile, decodifica fallita."); }
    await admitMediaFile(pin.name, active, deps, pin);
    check();
    const session = await openLocalVision({ ...files, deadline, signal });
    if (!session.ok) return refused(session);
    let result;
    try {
      await admitMediaFile(pin.name, active, deps, pin);
      check();
      result = await session.transcribe({ pixels, deadline, signal });
    } finally { await session.close(); }
    check();
    if (!result.ok) return refused(result);
    if ("empty" in result || !clean(result.text).trim() || result.text.trim() === "<<NESSUN TESTO>>") return ask("Risposta vuota o marcatore di testo assente.");
    if (result.truncated) return ask(failures.limits);
    const output = visionFrame(deps.maskOutput(clean(result.text)));
    let reason: string | undefined;
    if (output.incomplete) reason = failures.limits + " " + review;
    else {
      await admitMediaFile(pin.name, active, deps, pin);
      check();
      const control = ocr ? await checkOcr(ocr, photo.input, active, deps, deadline) : undefined;
      check();
      if (control === undefined) reason = "controllo OCR non eseguito";
      else if (!control && result.text.trim().split(/\s+/).length < 3) return ask("Meno di tre parole e controllo OCR vuoto.");
      else if (digits(control) !== digits(result.text)) reason = "Le cifre non coincidono con il controllo OCR. Verifica sull’immagine.";
    }
    const safeFile = deps.maskOutput(file.replaceAll("\\", "/"));
    check();
    return { status: output.incomplete ? "ask-human" : "ok", vision: true, mode: "locale", untrusted: true,
      file: safeFile, ...output, reason };
  } catch {
    return ask("Lettura o elaborazione non verificabile.");
  } finally {
    pixels?.fill(0);
    bytes?.fill(0);
    if (ctx.signal.aborted) return ask("Richiesta annullata.");
    if (signal.aborted || Date.now() >= deadline) return ask(failures.timeout);
  }
}

import { isAudioPath } from "../../audio/whisper-args.js";

export const invalidOcrLanguages = "Lingue OCR non valide. Usa /media-text --lang fra+eng immagine.png.";

// whisper.cpp b5454 (1.9.5), src/whisper.cpp g_lang, IDs 0–99 in order.
const whisperLanguages = new Set((
  "en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi " +
  "he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk " +
  "te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw " +
  "gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo " +
  "ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue"
).split(" "));

// Hints only. Never substitute one engine's code for another.
const ocrCodes = new Map([
  ["it", "ita"], ["fr", "fra"], ["en", "eng"], ["de", "deu"], ["es", "spa"], ["pt", "por"],
  ["ja", "jpn"], ["zh", "chi_sim"], ["ko", "kor"], ["ru", "rus"], ["ar", "ara"], ["nl", "nld"],
  ["tr", "tur"], ["pl", "pol"], ["ca", "cat"], ["sv", "swe"], ["id", "ind"], ["hi", "hin"],
  ["fi", "fin"], ["vi", "vie"], ["he", "heb"], ["uk", "ukr"], ["el", "ell"], ["ms", "msa"],
  ["cs", "ces"], ["ro", "ron"], ["da", "dan"], ["hu", "hun"], ["ta", "tam"], ["no", "nor"],
  ["th", "tha"], ["ur", "urd"], ["hr", "hrv"], ["bg", "bul"], ["lt", "lit"], ["la", "lat"],
  ["mi", "mri"], ["ml", "mal"], ["cy", "cym"], ["sk", "slk"], ["te", "tel"], ["fa", "fas"],
  ["lv", "lav"], ["bn", "ben"], ["sr", "srp"], ["az", "aze"], ["sl", "slv"], ["kn", "kan"],
  ["et", "est"], ["mk", "mkd"], ["br", "bre"], ["eu", "eus"], ["is", "isl"], ["hy", "hye"],
  ["ne", "nep"], ["mn", "mon"], ["bs", "bos"], ["kk", "kaz"], ["sq", "sqi"], ["sw", "swa"],
  ["gl", "glg"], ["mr", "mar"], ["pa", "pan"], ["si", "sin"], ["km", "khm"], ["yo", "yor"],
  ["af", "afr"], ["oc", "oci"], ["ka", "kat"], ["be", "bel"], ["tg", "tgk"], ["sd", "snd"],
  ["gu", "guj"], ["am", "amh"], ["yi", "yid"], ["lo", "lao"], ["uz", "uzb"], ["fo", "fao"],
  ["ht", "hat"], ["ps", "pus"], ["tk", "tuk"], ["mt", "mlt"], ["sa", "san"], ["lb", "ltz"],
  ["my", "mya"], ["bo", "bod"], ["tl", "tgl"], ["as", "asm"], ["tt", "tat"], ["jw", "jav"],
  ["su", "sun"], ["nn", "nor"],
]);
const invalidAudio = "Lingua audio non valida. Usa /media-text --lang it nota.wav oppure ometti --lang per il riconoscimento automatico.";

export function mediaLanguageError(path: string, languages: string): string | undefined {
  if (typeof path === "string" && isAudioPath(path)) {
    if (typeof languages !== "string") return invalidAudio;
    if (languages.includes("+")) return "Per l'audio scegli una sola lingua, ad esempio it.";
    if (whisperLanguages.has(languages)) return undefined;
    if (languages === "chi_tra") return "Codice Tesseract non valido per la voce, per l'audio usa zh.";
    for (const [audio, ocr] of ocrCodes) {
      if (languages === ocr) return "Codice Tesseract non valido per la voce, per l'audio usa " + audio + ".";
    }
    return invalidAudio;
  }
  // No dedicated traineddata for haw, ln, ha, ba, sn, so or mg.
  // Only haw would otherwise pass the three-letter OCR syntax check.
  if (languages === "haw") return invalidOcrLanguages;
  const hint = ocrCodes.get(languages);
  if (hint) return "Per Tesseract usa " + hint + ". Per l'audio usa " + languages + ".";
  // Three 15-character (3 + 2 × 6) codes and two separators at most.
  if (typeof languages !== "string" || languages.length > 47) return invalidOcrLanguages;
  const codes = languages.split("+");
  if (codes.length > 3 || new Set(codes).size !== codes.length ||
      codes.some(code => !/^[a-z]{3}(_[a-z]{3,5}){0,2}$/.test(code) || code === "osd" || code === "equ")) {
    return invalidOcrLanguages;
  }
  return undefined;
}

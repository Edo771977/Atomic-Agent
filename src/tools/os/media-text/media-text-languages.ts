import { isAudioPath } from "../../audio/whisper-args.js";

export const invalidOcrLanguages = "Lingue OCR non valide. Usa /media-text --lang fra+eng immagine.png.";

/** Accept data names only, never options, filenames, or Tesseract's special models. */
export function ocrLanguageError(path: string, languages: string): string | undefined {
  // Three 15-character (3 + 2 × 6) codes and two separators at most.
  if (typeof languages !== "string" || languages.length > 47) return invalidOcrLanguages;
  const codes = languages.split("+");
  if (codes.length > 3 || new Set(codes).size !== codes.length ||
      codes.some(code => !/^[a-z]{3}(_[a-z]{3,5}){0,2}$/.test(code) || code === "osd" || code === "equ")) {
    return invalidOcrLanguages;
  }
  if (typeof path === "string" && isAudioPath(path)) return "Per ora la scelta della lingua per l'audio non è ancora supportata.";
  return undefined;
}

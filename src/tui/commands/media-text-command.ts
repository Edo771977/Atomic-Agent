import { mediaLanguageError } from "../../tools/os/media-text/media-text-languages.js";
import { isAbsolute, win32 } from "node:path";

export const MEDIA_TEXT_USAGE = 'Usage: /media-text <file> (quote a path containing spaces, for example "audio/voice note.wav"), /media-text attach, /media-text detach.';
export type MediaTextAttachmentCommand = "attach" | "detach";

/** One literal argument. Backslashes are path characters, including inside quotes. */
export function parseMediaTextPath(raw: string): string | null {
  const value = raw.trim();
  const quoted = /^(?:"([^"\x00-\x1f]+)"|'([^'\x00-\x1f]+)')$/.exec(value);
  const path = quoted ? quoted[1] ?? quoted[2]! : /^[^\s"'\x00-\x1f]+$/.test(value) ? value : null;
  if (!path || isAbsolute(path) || win32.isAbsolute(path) || /^[a-z]:/i.test(path)) return null;
  return path;
}

export function parseMediaTextRequest(raw: string) {
  if (/^--engine(?:$|[\s=])/.test(raw)) {
    const match = /^--engine[ \t]+(ocr|vision)[ \t]+(.+)$/.exec(raw);
    if (!match || /[\r\n]/.test(raw)) return { systemMessage: MEDIA_TEXT_USAGE };
    raw = match[2]!;
    if (match[1] === "vision") {
      if (/^--lang(?:$|[\s=])/.test(raw)) return { systemMessage: "--lang non è disponibile con la visione locale." };
      const path = parseMediaTextPath(raw);
      if (!path || !/\.(png|jpe?g)$/i.test(path)) return { systemMessage: "Per la visione scegli una sola immagine PNG o JPEG." };
      return { mediaTextPath: path, mediaTextEngine: "vision" as const };
    }
  }
  if (/^--lang(?:$|[\s=])/.test(raw)) {
    const match = /^--lang[ \t]+(\S+)[ \t]+(.+)$/.exec(raw);
    const path = match && parseMediaTextPath(match[2]!);
    if (!match || !path || /[\r\n]/.test(raw)) return { systemMessage: MEDIA_TEXT_USAGE };
    const languages = match[1]!;
    const error = mediaLanguageError(path, languages);
    return error ? { systemMessage: error } : { mediaTextPath: path, mediaTextLanguages: languages };
  }
  const path = parseMediaTextPath(raw);
  return path === null ? { systemMessage: MEDIA_TEXT_USAGE } : { mediaTextPath: path };
}

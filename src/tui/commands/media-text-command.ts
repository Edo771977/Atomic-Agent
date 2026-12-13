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

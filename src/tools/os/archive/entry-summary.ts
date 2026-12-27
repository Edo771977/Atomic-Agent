import { safeBoundary } from "../read-document/document-position.js";

const guidance = "\n… [truncated] With approval, use os.fs.archive.extract into a new directory, then os.fs.read on the extracted text. Otherwise ask the user for the entry.";

export function entrySummary(text: string, cap: number, incomplete = false): string {
  if (!incomplete && text.length <= cap) return text;
  const room = Math.max(0, cap - guidance.length - " (truncated)".length);
  return text.slice(0, safeBoundary(text, Math.min(text.length, room))) + guidance;
}

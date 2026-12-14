import { neutraliseControlMarkers } from "../tools/control-marker-guard.js";
import { untrustedContentNote } from "../tools/untrusted-tool-output.js";
import { isWrappedUntrusted, stableUntrustedNonce, wrapUntrusted } from "../tools/untrusted-text.js";

export const LOCAL_TRANSCRIPT_SOURCE = "a local audio transcription";

const LABEL = "LOCAL TRANSCRIPT";
const SEPARATOR = "\n\n" + untrustedContentNote(LOCAL_TRANSCRIPT_SOURCE) + "\n";
const OPEN = SEPARATOR + `<<<UNTRUSTED ${LABEL} `;

/** Append only the already masked result returned by the human transcription command. */
export function attachLocalTranscript(message: string, file: string, text: string): string {
  const body = neutraliseControlMarkers(`File: ${JSON.stringify(file)}\n${text}`);
  return message + SEPARATOR + wrapUntrusted(LABEL, body, stableUntrustedNonce(body));
}

/**
 * Persisted user turns carry only their normal text. Authority consumers use
 * the typed part of a complete framed suffix, including after a session reload.
 */
export function splitLocalTranscript(message: string): { typed: string; attachment: string } | null {
  const at = message.lastIndexOf(OPEN);
  if (at < 0 || !isWrappedUntrusted(message.slice(at + SEPARATOR.length), LABEL)) return null;
  return { typed: message.slice(0, at), attachment: message.slice(at) };
}

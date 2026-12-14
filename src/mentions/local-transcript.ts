import { neutraliseControlMarkers } from "../tools/control-marker-guard.js";
import { untrustedContentNote } from "../tools/untrusted-tool-output.js";
import { isWrappedUntrusted, stableUntrustedNonce, wrapUntrusted } from "../tools/untrusted-text.js";

export const LOCAL_TRANSCRIPT_SOURCE = "a local audio transcription";

const LABEL = "LOCAL TRANSCRIPT";
const IMAGE_SOURCE = "a local image text extraction";
const separator = (source: string) => "\n\n" + untrustedContentNote(source) + "\n";

/** Only attach masked output from the human command. Keep the saved audio wire format. */
export function attachLocalTranscript(message: string, file: string, text: string, kind: "audio" | "image" = "audio"): string {
  const body = neutraliseControlMarkers("File: " + JSON.stringify(file) + "\n" + text);
  const source = kind === "image" ? IMAGE_SOURCE : LOCAL_TRANSCRIPT_SOURCE;
  return message + separator(source) + wrapUntrusted(LABEL, body, stableUntrustedNonce(body));
}

/** Recover typed authority and provenance from a complete framed suffix after reload. */
export function splitLocalTranscript(message: string): { typed: string; attachment: string; source: string } | null {
  for (const source of [LOCAL_TRANSCRIPT_SOURCE, IMAGE_SOURCE]) {
    const prefix = separator(source);
    const at = message.lastIndexOf(prefix + "<<<UNTRUSTED " + LABEL + " ");
    if (at >= 0 && isWrappedUntrusted(message.slice(at + prefix.length), LABEL)) {
      return { typed: message.slice(0, at), attachment: message.slice(at), source };
    }
  }
  return null;
}

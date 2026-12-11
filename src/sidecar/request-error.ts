/** Only these fixed labels may cross the sidecar request error boundary. */
export const REQUEST_ERROR_MESSAGES = {
  app_preview_unavailable: "Local app preview unavailable. Enable tools.apps.enabled, memory and read scope, and use Linux with verified Bubblewrap network isolation and installed Chromium. No fallback is permitted.",
  app_content_changed: "Local app changed. Open it again for a new explicit approval.",
  app_preview_declined: "App preview was not opened. A human decision is required; a denial remains in force for this turn.",
  invalid_request: "no active runtime — call start_session first",
  unknown_method: "Unknown request method.",
  invalid_params: "Invalid request parameters.",
  session_mismatch: "The requested session is not active.",
  session_busy: "The active session changed. Submit the request again.",
  handler_failed: "The request failed.",
} as const;

export type RequestErrorCode = keyof typeof REQUEST_ERROR_MESSAGES;

/** Validation sites choose a public code; optional detail stays inside the runtime. */
export class SidecarRequestError extends Error {
  constructor(readonly code: RequestErrorCode, internalDetail?: string) {
    super(internalDetail ?? REQUEST_ERROR_MESSAGES[code]);
  }
}

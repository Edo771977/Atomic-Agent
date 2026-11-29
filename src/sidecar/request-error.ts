/** Only these fixed labels may cross the sidecar request error boundary. */
export const REQUEST_ERROR_MESSAGES = {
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

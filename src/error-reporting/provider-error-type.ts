/** Only fixed, reviewed provider type literals may leave the machine. */
const TYPES = new Set([
  "invalid_request_error", "authentication_error", "permission_error",
  "not_found_error", "rate_limit_error", "api_error", "overloaded_error", "server_error",
  "exceed_context_size_error", "unavailable_error", "not_supported_error", "insufficient_quota",
]);
export function safeProviderErrorType(type: unknown): string | undefined {
  return typeof type === "string" && TYPES.has(type) ? type : undefined;
}

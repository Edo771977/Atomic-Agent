/** Runtime request admission estimates serialized UTF-8 bytes with framing. */
export const REQUEST_BODY_BYTES_PER_TOKEN = 3;
const FRAMING_TOKENS = 1024;

export function requestBodyInputTokens(bytes: number): number {
  return Math.ceil(bytes / REQUEST_BODY_BYTES_PER_TOKEN) + FRAMING_TOKENS;
}

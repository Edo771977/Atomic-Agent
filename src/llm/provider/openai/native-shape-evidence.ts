/** Fixed shape decision from provider text, before diagnostic redaction. */
export function nativeShapeRejected(status: unknown, text: string): boolean {
  return status === 400 && /\brole\b|\broles\b|tool_call_id|tool_calls|\bmessages\b/i.test(text);
}

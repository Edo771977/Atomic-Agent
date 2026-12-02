import { maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";

export function validUsageNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}
export const cleanUsageNumber = (value: unknown): number => validUsageNumber(value) ? value : 0;
export function safeUsageId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value) <= 256
    && !/[\x00-\x1f\x7f-\x9f]/.test(value) && !["__proto__", "prototype", "constructor"].includes(value);
}
export function projectUsageId(value: string, known: readonly KnownSecret[]): string {
  if (/(?:[a-z][a-z0-9+.-]*:\/\/|[a-z]:[\\/]|\\\\|(?:^|[^\p{L}\p{N}._-])[\\/]|^[a-z]:)/iu.test(value)) return "[hidden-id]";
  return maskSecrets(value, known) === value ? value : "[redacted-id]";
}

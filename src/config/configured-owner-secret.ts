import { isUsableKnownSecretValue, type KnownSecret } from "../error-reporting/secret-detector.js";

/** Names only: a discarded configured value is reported once per process. */
const warnedWeakOwners = new Set<string>();

/** Normalize saved owner values before applying inferred-secret admission. */
export function configuredOwnerSecret(name: string, value: string): KnownSecret | null {
  // Use the same minimum length and placeholder/prose rules as environment values.
  // Unlike a verified active serve key, a saved entry is not proof of a credential.
  const normalized = value.trim();
  if (normalized.length === 0) return null;
  if (isUsableKnownSecretValue(normalized)) return { label: name, value: normalized };
  const warningName = name.toUpperCase();
  if (!warnedWeakOwners.has(warningName)) {
    warnedWeakOwners.add(warningName);
    process.stderr.write(`atomic-agent: ${warningName} is too weak for inferred-secret masking; configured value ignored.\n`);
  }
  return null;
}

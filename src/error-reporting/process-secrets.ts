/**
 * Secrets this process holds in memory only, offered to the secret
 * masker (ATO-1705).
 *
 * Most of the agent's own secrets are found by name: `.env` is loaded
 * into `process.env` (`knownSecretsFromEnv`) and the config file holds
 * the rest (`runtimeKnownSecrets`). The key `atomic-agent serve` runs
 * with is neither when it came from `--api-key` or from the generated
 * `<stateDir>/serve-api.key`: a tool that printed it (`ps` showing a
 * launcher's command line, a log the agent reads back) would hand it to
 * the model, the transcript and the trace. Serve registers it here once
 * it is resolved, and every masking site adds {@link processSecrets} to
 * its exact values, the way `commandIssuedSecrets` does for a provider
 * key command's token.
 *
 * Only registration, never a way back to the value for anyone but the
 * masker: the list is not exported as mutable state.
 */

import type { KnownSecret } from "./secret-detector.js";

const retained = new Set<KnownSecret>();
/** Validated config sources retain masking-only snapshots, never ambient credentials. */
const configured = new Map<string, readonly KnownSecret[]>();

export function replaceConfiguredSecrets(source: string, secrets: readonly KnownSecret[]): void {
  if (secrets.length === 0) configured.delete(source);
  else configured.set(source, secrets.map(secret => ({ ...secret })));
}

/** Runtime tool/report/export masking; separate from the server trace/compressor policy. */
export function configuredSecrets(): KnownSecret[] {
  return [...configured.values()].flat();
}

/** Independently owned registrations, released only after their server shuts down. */
export function registerProcessSecret(label: string, value: string): () => void {
  if (value.length === 0) return () => {};
  const values = new Set([value, encodeURIComponent(value)]);
  const secrets: KnownSecret[] = [...values].map(encoded => ({ label, value: encoded, exact: true }));
  for (const secret of secrets) retained.add(secret);
  return () => { for (const secret of secrets) retained.delete(secret); };
}

/** The secrets registered in this process, for `maskSecrets`. */
export function processSecrets(): KnownSecret[] {
  return [...retained];
}

/** Tests only: forget every registered secret. */
export function clearProcessSecretsForTests(): void {
  retained.clear();
  configured.clear();
}

import { createHash } from "node:crypto";

/** An observation fingerprint, not an attestation of the weights served. */
export function observedModelKey(model: string): string {
  return createHash("sha256").update(model).digest("hex");
}

/** An automatic selector is not a concrete completion model, even if an adapter echoes it. */
export function isAutomaticModelSelector(model: string): boolean {
  return /(?:^|\/)auto(?:$|:)/i.test(model);
}

/** Keep configured routes and observed models distinct without exposing paths. */
export function measuredLegIdentity(
  provider: string,
  model: string,
  safeLabel: string,
  modelKey?: string,
): { key: string; label: string } | null {
  if (modelKey === undefined && (isAutomaticModelSelector(model) || model === provider)) return null;
  const route = observedModelKey(JSON.stringify([provider, model]));
  const suffix = modelKey === undefined ? "~unobserved"
    : modelKey === observedModelKey(model) ? "" : `~observed-${modelKey.slice(0, 12)}`;
  return {
    key: JSON.stringify([route, modelKey ?? null]),
    label: `${safeLabel}${safeLabel === `${provider}:${model}` ? "" : `~${route.slice(0, 12)}`}${suffix}`,
  };
}

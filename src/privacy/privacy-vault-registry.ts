/**
 * One {@link PrivacyVault} per session (ATO-599), so placeholders stay
 * stable across the turns of a chat and never mean another chat's data.
 * In memory only, like the vaults themselves. The counters read here
 * feed the "masked N" line of the Privacy tab and Settings › Privacy.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { knownSecretsFromEnv, type KnownSecret } from "../error-reporting/secret-detector.js";
import { PrivacyArchiveLimitError, PrivacyVault } from "./privacy-vault.js";
import { isAuxiliaryPartition } from "./auxiliary-partitions.js";
import { PrivacyVaultScopeError } from "./privacy-vault-scope-error.js";

const MAX_SESSION_VAULTS = 128;
const CLOSED_SESSION_TTL_MS = 30 * 60_000;
const CLOSED_WORKER_TTL_MS = 5 * 60_000;
const vaults = new Map<string, PrivacyVault>();
const closedSessions = new Map<string, number>();
const closedWorkers = new Map<string, number>();
const activeTurns = new Map<string, number>();

/** Slash is reserved for internal archive keys: sessionIdError rejects it in chat IDs. */
function auxiliaryOwner(id: string): string | null {
  const separator = id.indexOf("/");
  return separator > 0 && isAuxiliaryPartition(id.slice(0, separator)) ? id.slice(separator + 1) : null;
}

/** Each step removes a trusted internal prefix; a real chat ID is an opaque leaf. */
function* archiveOwners(id: string): Generator<string> {
  for (let current: string | null = id; current !== null; current = auxiliaryOwner(current)) yield current;
}

function pruneClosed(ids: Map<string, number>, now: number): void {
  for (const [id, expires] of ids) {
    if (expires > now) break;
    ids.delete(id);
  }
}

function isClosed(id: string): boolean {
  const now = performance.now();
  pruneClosed(closedSessions, now);
  pruneClosed(closedWorkers, now);
  for (const owner of archiveOwners(id)) {
    if (closedSessions.has(owner) || closedWorkers.has(owner)) return true;
  }
  return false;
}

function markClosed(id: string, worker = id.startsWith("s-w-")): void {
  const ids = worker ? closedWorkers : closedSessions;
  const now = performance.now();
  pruneClosed(ids, now);
  ids.delete(id);
  ids.set(id, now + (worker ? CLOSED_WORKER_TTL_MS : CLOSED_SESSION_TTL_MS));
}

function trimVaults(): void {
  for (const id of vaults.keys()) {
    if (vaults.size <= MAX_SESSION_VAULTS) break;
    if (!activeTurns.has(id)) vaults.delete(id);
  }
}

export function pinPrivacyVault(sessionId: string): () => void {
  const id = vaultKey(sessionId);
  activeTurns.set(id, (activeTurns.get(id) ?? 0) + 1);
  return () => {
    const remaining = (activeTurns.get(id) ?? 1) - 1;
    if (remaining > 0) activeTurns.set(id, remaining);
    else activeTurns.delete(id);
    trimVaults();
  };
}
/**
 * Fusion worker session id -> its parent session id (ATO-1083). A cloud
 * worker masks with its parent chat's vault, so the planner and every
 * cloud worker of a chat use the same placeholders, and "masked N"
 * counts a value once per chat however many workers saw it.
 */
const aliases = new Map<string, string>();
const vaultKey = (id: string): string => aliases.get(id) ?? id;
const turnShield = new AsyncLocalStorage<{ id: string; enabled: boolean; shared: boolean }>();
const workerReferences = new AsyncLocalStorage<Map<PrivacyVault, Set<string>> | null>();
const requestVault = new AsyncLocalStorage<{ vault?: PrivacyVault; enabled: boolean; knownSecrets?: () => readonly KnownSecret[] }>();

/** A single auxiliary completion owns this archive, independently of its routing partition. */
export function withFreshPrivacyVault<T>(run: () => T, options: {
  enabled?: boolean;
  knownSecrets?: () => readonly KnownSecret[];
} = {}): T {
  const enabled = options.enabled ?? isPrivacyShieldEnabledForRequest();
  return workerReferences.run(null, () => requestVault.run({ ...options, enabled }, run));
}

/** Acquire once at the provider boundary; keep that same object through restoration. */
export function privacyVaultForRequest(sessionId: string | undefined): PrivacyVault {
  const request = requestVault.getStore();
  if (request) return request.vault ??= newVault(request.knownSecrets);
  const colon = sessionId?.indexOf(":") ?? -1;
  if (sessionId && colon > 0 && isAuxiliaryPartition(sessionId.slice(0, colon))
    && turnShield.getStore()?.id !== vaultKey(sessionId)) {
    // A routing ID cannot tell us whether its suffix is a real colon ID
    // or another partition. Refuse ambiguity rather than guessing ownership.
    throw new PrivacyVaultScopeError(sessionId.slice(0, colon));
  }
  return privacyVaultFor(sessionId);
}

function newVault(secrets = () => knownSecrets()): PrivacyVault {
  return new PrivacyVault(secrets, {
    record(vault, references) {
      const scope = workerReferences.getStore();
      if (!scope) return;
      const seen = scope.get(vault) ?? new Set<string>();
      for (const reference of references) seen.add(reference);
      scope.set(vault, seen);
    },
    canRestore(vault, reference) {
      const scope = workerReferences.getStore();
      return !scope || scope.get(vault)?.has(reference) === true;
    },
  });
}

/** Workers inherit their parent turn's setting, including after a live toggle. */
export function withPrivacyShieldTurn<T>(sessionId: string, run: () => T): T {
  const owner = aliases.get(sessionId);
  const parent = turnShield.getStore();
  const turn = owner !== undefined && parent?.id === owner
    ? parent
    : { id: owner ?? sessionId, enabled: shieldEnabled, shared: owner !== undefined };
  return workerReferences.run(owner === undefined ? null : new Map(), () => turnShield.run(turn, run));
}

export function isPrivacyShieldEnabledForRequest(sessionId?: string): boolean {
  const request = requestVault.getStore();
  if (request) return request.enabled;
  const turn = turnShield.getStore();
  return turn && (!sessionId || turn.id === vaultKey(sessionId)) ? turn.enabled : shieldEnabled;
}
/** The agent's own keys (its `.env` is loaded into `process.env`). */
let knownSecrets: () => readonly KnownSecret[] = () => knownSecretsFromEnv();
let shieldEnabled = false;

/**
 * Bootstrap sets the process default from config at startup. Provider
 * overrides are captured separately when their adapters are built.
 */
export function isPrivacyShieldEnabled(): boolean {
  return shieldEnabled;
}

export function setPrivacyShieldEnabled(enabled: boolean): void {
  shieldEnabled = enabled;
}

/** Exact values every new vault treats as secret (the agent's own keys). */
export function setPrivacyKnownSecrets(source: () => readonly KnownSecret[]): void {
  knownSecrets = source;
}

export function privacyVaultFor(sessionId: string | null | undefined): PrivacyVault {
  // Auxiliary calls have no session lifetime and must not share substitutions.
  if (!sessionId || isClosed(sessionId)) return newVault();
  const key = vaultKey(sessionId);
  const vault = vaults.get(key) ?? newVault();
  vaults.delete(key);
  vaults.set(key, vault);
  trimVaults();
  return vault;
}

/** Rebuild without invalidating the references used by an in-flight response. */
export function rebuildPrivacyVault(
  sessionId: string | undefined,
  previous: PrivacyVault,
  mask: (fresh: PrivacyVault) => void,
): PrivacyVault {
  const request = requestVault.getStore();
  if (request) {
    const fresh = newVault();
    mask(fresh);
    if (request.vault === previous) request.vault = fresh;
    return fresh;
  }
  const turn = turnShield.getStore();
  if (turn?.shared && sessionId && turn.id === vaultKey(sessionId)) throw new PrivacyArchiveLimitError();
  const fresh = newVault();
  mask(fresh);
  if (sessionId) {
    const key = vaultKey(sessionId);
    if (vaults.get(key) === previous) vaults.set(key, fresh);
  }
  return fresh;
}

/**
 * Make `sessionId` (a Fusion worker) use `parentSessionId`'s vault. A
 * parent that is itself linked resolves to its own parent.
 */
export function linkPrivacyVault(sessionId: string, parentSessionId: string): void {
  if (sessionId === parentSessionId) return;
  const parent = vaultKey(parentSessionId);
  if (isClosed(parent)) {
    closePrivacyVault(sessionId, true);
    return;
  }
  if (isClosed(sessionId)) return;
  aliases.set(sessionId, parent);
  const turn = turnShield.getStore();
  if (turn?.id === parent) turn.shared = true;
}

/** A worker can run another turn under the same ID. */
export function unlinkPrivacyVault(sessionId: string): void {
  aliases.delete(sessionId);
}

/** Release the archive of a finished chat that can still be continued. */
export function releasePrivacyVault(sessionId: string): void {
  dropDerivedVaults(sessionId);
}

function dropDerivedVaults(id: string): void {
  for (const key of vaults.keys()) {
    for (const owner of archiveOwners(key)) {
      if (owner === id) { vaults.delete(key); break; }
    }
  }
}

/** Drop a session's vault (the session was deleted), and its worker links. */
export function forgetPrivacyVault(sessionId: string): void {
  closePrivacyVault(sessionId);
}

function closePrivacyVault(sessionId: string, worker?: boolean): void {
  markClosed(sessionId, worker);
  dropDerivedVaults(sessionId);
  aliases.delete(sessionId);
  for (const [worker, parent] of aliases) {
    if (parent === sessionId) {
      markClosed(worker, true);
      dropDerivedVaults(worker);
      aliases.delete(worker);
    }
  }
}

/** Protect evidence from restored provider values without changing the archive. */
export function redactPrivacyEvidence<T>(sessionId: string, value: T, options?: { always?: boolean }): T {
  const vault = vaults.get(vaultKey(sessionId));
  if (vault) return vault.redactEvidence(value);
  return options?.always || isPrivacyShieldEnabledForRequest(sessionId)
    ? new PrivacyVault(() => knownSecrets()).redactEvidence(value)
    : value;
}

/** A status read must not create a vault or change eviction order. */
export function privacyShieldSessionStats(id: string): { masked: number; lastRequest: number } {
  const stats = vaults.get(vaultKey(id))?.stats();
  return { masked: stats?.distinct ?? 0, lastRequest: stats?.lastRequest ?? 0 };
}

export interface PrivacyShieldTotals {
  /** Distinct values masked, summed across retained session archives. */
  masked: number;
  /** Sessions that had anything masked. */
  sessions: number;
}

export function privacyShieldTotals(): PrivacyShieldTotals {
  let masked = 0;
  let sessions = 0;
  for (const vault of vaults.values()) {
    const { distinct } = vault.stats();
    masked += distinct;
    if (distinct > 0) sessions += 1;
  }
  return { masked, sessions };
}

/** Tests only. */
export function resetPrivacyVaults(): void {
  vaults.clear();
  closedSessions.clear();
  closedWorkers.clear();
  activeTurns.clear();
  aliases.clear();
  knownSecrets = () => knownSecretsFromEnv();
  shieldEnabled = false;
}

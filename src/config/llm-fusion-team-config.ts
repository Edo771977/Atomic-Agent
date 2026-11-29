import { isSetAsideString } from "./config-primitives.js";
import { ConfigValidationError } from "./config-validation-error.js";
import { SUBSCRIPTION_CLI_KIND } from "./provider-auth-mode.js";

/**
 * `llm.runMode.fusion.team` (issue #37): which models may direct a fusion
 * session, which may work its tasks and which may review them. Each
 * member is `"<providerId>:<model>"`, split at the first `:`, so one
 * provider entry can sit in the team with several models. Without the
 * block, fusion runs on `orchestratorProvider` / `workerProvider` as
 * before; with it, those keys name the defaults.
 */
export type UserFusionTeamConfig = {
  /**
   * Models that may direct a fusion session (plan, delegate, reply), as
   * `"<providerId>:<model>"`. At least one; each provider id must name a
   * configured provider. The director is chosen per session;
   * `orchestratorProvider` names the default one.
   */
  directors: string[];
  /**
   * Models that may run a delegated task, as `"<providerId>:<model>"`.
   * A task's worker must be one of these. `workerProvider` names the
   * default when it is a member; otherwise the first reachable one.
   */
  workers?: string[];
  /**
   * Models that may review a finished task, as `"<providerId>:<model>"`.
   * Listing any turns per-task review on unless `review` is `"off"`
   * (issue #38). No fitting reviewer for a task: `judgeProvider` reviews
   * it when `judge` is on, else no model does. A Codex subscription
   * (`subscription-cli`, cli `codex`, run read-only) can review; with no
   * model of its own, list it as `"<providerId>:default"` (issue #71).
   */
  reviewers?: string[];
  /**
   * Among reviewers no weaker than the worker (by the model tier table;
   * a local model is below any cloud one), prefer one whose family
   * (Anthropic, OpenAI, local, other) differs from the worker's. A
   * stronger reviewer of the worker's own family still comes before an
   * equal one of another. `false`: config order within each strength.
   * Default `true`.
   */
  crossFamilyReview?: boolean;
  /**
   * Per-task review by a reviewer (issue #38). Unset: on when
   * `reviewers` lists any, else `judge` decides as before. `"on"` or
   * `"off"` set it explicitly, whatever `judge` says.
   */
  review?: "on" | "off";
  /**
   * How many extra passes a task gets when its review asks for changes,
   * within the turn's budget: 0, 1 or 2. Default 2.
   */
  reviewPasses?: 0 | 1 | 2;
  /**
   * How often, in minutes, a running task of a team run is checked for
   * progress (issue #43): 0 to 60, 0 turns the watch off. A task's own
   * `watchMinutes` in `fusion.delegate` wins. Default 5.
   */
  watchEveryMinutes?: number;
  /**
   * At most this many judge calls per watched task when its progress is
   * unclear, across all its runs (review passes and an escalation
   * re-run), counted against the turn's budget: 1 to 10. Default 3.
   */
  watchMaxChecks?: number;
  /**
   * The model that reviews a project plan before the plan gate reaches
   * the person (issue #118), as `"<providerId>:<model>"`. Unset: the
   * first of `reviewers`; neither: no plan review. In a folder whose
   * `projects.constraints` restrict providers, only a member the policy
   * allows reviews the plan; with none, the review is skipped and the
   * gate says so.
   */
  planReviewer?: string;
  /**
   * How many times a plan the plan reviewer fails goes back to the
   * director before the gate reaches the person with the open notes:
   * 0 to 3. Default 2.
   */
  planReviewRounds?: number;
};

export const FUSION_TEAM_REVIEW_MODES: readonly NonNullable<UserFusionTeamConfig["review"]>[] = ["on", "off"];
export const FUSION_TEAM_REVIEW_PASSES: readonly NonNullable<UserFusionTeamConfig["reviewPasses"]>[] = [0, 1, 2];
/** `reviewPasses` when unset. */
export const DEFAULT_FUSION_TEAM_REVIEW_PASSES: NonNullable<UserFusionTeamConfig["reviewPasses"]> = 2;

/** `planReviewRounds` when unset (issue #118). */
export const DEFAULT_FUSION_TEAM_PLAN_REVIEW_ROUNDS = 2;
export const FUSION_TEAM_PLAN_REVIEW_ROUNDS_LIMIT = 3;

/** `watchEveryMinutes` when unset. */
export const DEFAULT_FUSION_TEAM_WATCH_EVERY_MINUTES = 5;
/** `watchMaxChecks` when unset. */
export const DEFAULT_FUSION_TEAM_WATCH_MAX_CHECKS = 3;
/** The bounds of `watchEveryMinutes` (and of a task's `watchMinutes`, clamped). */
export const FUSION_TEAM_WATCH_MAX_MINUTES = 60;
export const FUSION_TEAM_WATCH_MAX_CHECKS_LIMIT = 10;

/**
 * The member model that means "the provider entry's own model" (issue
 * #71), for a `subscription-cli` entry only: `"codex-cli:default"`
 * reviews on a Codex subscription that names no model, so Codex uses the
 * ChatGPT account's default. Its calls run on the entry itself
 * (`ProviderRegistry.modelVariant`), never on a copy asking for a model
 * called "default". Validation refuses it for any other kind: an API
 * provider is priced and tiered by the model it names.
 */
export const TEAM_MEMBER_PROVIDER_MODEL = "default";

/** The two halves of a team member; null when `raw` is not `"<providerId>:<model>"` with both halves non-blank. */
export function splitTeamMemberRef(raw: string): { providerId: string; model: string } | null {
  const at = raw.indexOf(":");
  if (at <= 0) return null;
  const providerId = raw.slice(0, at);
  const model = raw.slice(at + 1);
  if (providerId.trim().length === 0 || model.trim().length === 0) return null;
  return { providerId, model };
}

function parseMembers(
  raw: unknown,
  providerIds: ReadonlySet<string>,
  field: string,
  expectation: string,
  kindOf: ((providerId: string) => string | undefined) | undefined,
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ConfigValidationError(field, expectation);
  }
  const seen = new Set<string>();
  return raw.map((value, i) => {
    const at = `${field}[${i}]`;
    const member = parseMember(value, providerIds, at, kindOf);
    if (seen.has(member)) throw new ConfigValidationError(at, `duplicate member ${JSON.stringify(value)}`);
    seen.add(member);
    return member;
  });
}

/** One `"<providerId>:<model>"` member checked against the providers. */
function parseMember(
  value: unknown,
  providerIds: ReadonlySet<string>,
  at: string,
  kindOf: ((providerId: string) => string | undefined) | undefined,
): string {
  const colon = typeof value === "string" ? value.indexOf(":") : -1;
  if (typeof value !== "string" || colon <= 0) {
    throw new ConfigValidationError(at, `expected "<providerId>:<model>", got ${JSON.stringify(value)}`);
  }
  const split = splitTeamMemberRef(value);
  if (split === null) throw new ConfigValidationError(at, `empty model in ${JSON.stringify(value)}`);
  if (split.providerId !== split.providerId.trim() || split.model !== split.model.trim() || /[\r\n\0\u200b]/.test(value)) {
    throw new ConfigValidationError(at, `member must not contain surrounding whitespace or invisible characters: ${JSON.stringify(value)}`);
  }
  if (!providerIds.has(split.providerId)) {
    throw new ConfigValidationError(at, `unknown provider id ${JSON.stringify(split.providerId)}`);
  }
  // Issue #71: `default` stands for the entry's own model on a
  // subscription CLI only. An API provider is priced and tiered by the
  // model it names, and a server may serve a model called "default".
  if (split.model === TEAM_MEMBER_PROVIDER_MODEL && kindOf?.(split.providerId) !== SUBSCRIPTION_CLI_KIND) {
    throw new ConfigValidationError(
      at,
      `"${TEAM_MEMBER_PROVIDER_MODEL}" names the entry's own model only for a ${SUBSCRIPTION_CLI_KIND} provider; name the model of ${JSON.stringify(split.providerId)}`,
    );
  }
  return value;
}

/** Validate `llm.runMode.fusion.team` against the configured provider ids. */
export function parseFusionTeam(
  raw: unknown,
  providerIds: ReadonlySet<string>,
  field: string,
  /** The provider entry's kind; `default` members are refused unless it is `subscription-cli`. */
  kindOf?: (providerId: string) => string | undefined,
): UserFusionTeamConfig {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ConfigValidationError(field, "expected object");
  }
  const obj = raw as Record<string, unknown>;
  const out: UserFusionTeamConfig = {
    directors: parseMembers(obj.directors, providerIds, `${field}.directors`, "expected a non-empty array of members", kindOf),
  };
  for (const key of ["workers", "reviewers"] as const) {
    if (obj[key] !== undefined) {
      out[key] = parseMembers(obj[key], providerIds, `${field}.${key}`, "expected an array of members, at least one", kindOf);
    }
  }
  if (obj.crossFamilyReview !== undefined) {
    if (typeof obj.crossFamilyReview !== "boolean") {
      throw new ConfigValidationError(`${field}.crossFamilyReview`, "expected boolean");
    }
    out.crossFamilyReview = obj.crossFamilyReview;
  }
  if (obj.review !== undefined && !isSetAsideString(obj.review, FUSION_TEAM_REVIEW_MODES, `${field}.review`, undefined)) {
    if (obj.review !== "on" && obj.review !== "off") {
      throw new ConfigValidationError(`${field}.review`, "expected on|off");
    }
    out.review = obj.review;
  }
  if (obj.reviewPasses !== undefined) {
    const passes = FUSION_TEAM_REVIEW_PASSES.find((n) => n === obj.reviewPasses);
    if (passes === undefined) {
      throw new ConfigValidationError(`${field}.reviewPasses`, "expected 0, 1 or 2");
    }
    out.reviewPasses = passes;
  }
  const integerIn = (key: "watchEveryMinutes" | "watchMaxChecks" | "planReviewRounds", min: number, max: number): void => {
    const value = obj[key];
    if (value === undefined) return;
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw new ConfigValidationError(`${field}.${key}`, `expected an integer from ${min} to ${max}`);
    }
    out[key] = value;
  };
  integerIn("watchEveryMinutes", 0, FUSION_TEAM_WATCH_MAX_MINUTES);
  integerIn("watchMaxChecks", 1, FUSION_TEAM_WATCH_MAX_CHECKS_LIMIT);
  if (obj.planReviewer !== undefined) out.planReviewer = parseMember(obj.planReviewer, providerIds, `${field}.planReviewer`, kindOf);
  integerIn("planReviewRounds", 0, FUSION_TEAM_PLAN_REVIEW_ROUNDS_LIMIT);
  return out;
}

/**
 * The team without the members whose provider `drop` matches, or
 * undefined when no director is left (a team must have one, so the file
 * stays readable). Returns `team` itself when nothing matched.
 */
export function teamWithoutProviders(
  team: UserFusionTeamConfig,
  drop: (providerId: string) => boolean,
): UserFusionTeamConfig | undefined {
  const keep = (list: readonly string[]): string[] =>
    list.filter((member) => !drop(splitTeamMemberRef(member)?.providerId ?? ""));
  const directors = keep(team.directors);
  const workers = team.workers === undefined ? undefined : keep(team.workers);
  const reviewers = team.reviewers === undefined ? undefined : keep(team.reviewers);
  const planReviewer = team.planReviewer === undefined ? undefined : keep([team.planReviewer])[0];
  if (
    directors.length === team.directors.length &&
    workers?.length === team.workers?.length &&
    reviewers?.length === team.reviewers?.length &&
    planReviewer === team.planReviewer
  ) {
    return team;
  }
  if (directors.length === 0) return undefined;
  return {
    directors,
    ...(workers !== undefined && workers.length > 0 ? { workers } : {}),
    ...(reviewers !== undefined && reviewers.length > 0 ? { reviewers } : {}),
    ...(team.crossFamilyReview === undefined ? {} : { crossFamilyReview: team.crossFamilyReview }),
    ...(team.review === undefined ? {} : { review: team.review }),
    ...(team.reviewPasses === undefined ? {} : { reviewPasses: team.reviewPasses }),
    ...(team.watchEveryMinutes === undefined ? {} : { watchEveryMinutes: team.watchEveryMinutes }),
    ...(team.watchMaxChecks === undefined ? {} : { watchMaxChecks: team.watchMaxChecks }),
    ...(planReviewer === undefined ? {} : { planReviewer }),
    ...(team.planReviewRounds === undefined ? {} : { planReviewRounds: team.planReviewRounds }),
  };
}

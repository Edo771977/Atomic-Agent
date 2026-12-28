/** Explicit native Windows reliability gate; the Linux full suite remains separate. */
import { spawnSync } from 'node:child_process';

/** Per-test and per-hook ceiling for the Windows gate's single-worker run. */
export const WINDOWS_GATE_TEST_TIMEOUT_MS = 60_000;
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCi, testArgs } from './run-tests.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
/** Directories whose test files must each be classified below. */
export const coreDirectories = ['src/tools/fusion', 'src/tools/verify', 'sdk/typescript/src'];
/** Explicit runtime seams outside the directory-wide portability classification. */
export const externalCriticalFiles = [
  'src/tools/os/screen/screen-windows-contract.test.ts',
  'src/tools/app/app-writer.test.ts',
  'src/tools/os/office/xlsx-dependency-security.test.ts',
  'src/tools/os/office/xlsx-tool.test.ts',
  'src/tools/app/app-format.test.ts',
  'src/tools/app/app-reader.test.ts',
  'src/tools/app/app-name-display.test.ts',
  // Night 7 path admission: native junctions and real 8.3 names.
  'src/sandbox/sandbox-cache-env.test.ts',
  'src/sandbox/sandbox-cache-mount-proof.test.ts',
  'src/sandbox/sandbox-cache-scavenger.test.ts',
  'src/sandbox/sandbox-cache-users.test.ts',
  'src/sandbox/workspace-root-guard.test.ts',
  'src/sandbox/command-runner-routing.test.ts',
  'src/mentions/mention-kinds.test.ts',
  'src/llm/llama-core-record-security.test.ts',
  'src/local-llm/core/core-moe-load.test.ts',
  'src/logbook/logbook-preferences.test.ts',
  'src/logbook/logbook-reader.test.ts',
  'src/logbook/logbook-settings.test.ts',
  'src/local-llm/server/cpu-moe.test.ts',
  'src/config/local-models/cpu-moe-config.test.ts',
  'src/local-llm/server/port-holder.test.ts',
  // W4.3c: transient records, closed 401 metadata and turn recovery.
  'src/local-llm/core/core-record-read.test.ts',
  'src/llm/llama-own-engine-state.test.ts',
  'src/llm/llama-server-client-foreign-401.test.ts',
  'src/agent/turn/turn-recovery-local-engine.test.ts',
  // W4.3b: fixed-port CLI startup and fork ownership regressions.
  'src/cli/models-start-port-clearance.test.ts',
  'src/local-llm/server/port-reclaim.test.ts',
  'src/local-llm/server/port-reclaim-core-ownership.test.ts',
  // W33.1: upstream guard, complete operand inventory and resolved transports.
  'src/tools/os/fs/lsp/lsp-process-lifecycle.test.ts',
  'src/tools/os/fs/lsp/lsp-read-dispatch.test.ts',
  'src/tools/os/fs/lsp/lsp-read-text-regression.test.ts',
  'src/tools/os/fs/lsp/lsp-diagnostic-text-regression.test.ts',
  'src/tools/os/git/git-network-barrier.test.ts',
  'src/tools/os/git/git-local-scope.test.ts',
  'src/tools/os/git/git-local-scale.test.ts',
  'src/tools/os/git/git-security-docs.test.ts',
  'src/tools/browser/scenario-store.test.ts',
  'src/tools/browser/scenario-store-screen-contract.test.ts',
  // Shared mentions: whole-file admission and turn-order contracts.
  'src/agent/mention-input-order.test.ts',
  'src/mentions/mention-git-dispatch.test.ts',
  'src/mentions/mention-url-guard.test.ts',
  'src/mentions/scoped-mentions.test.ts',
  'src/runtime/composition/runtime-mentions.test.ts',
  'src/tools/os/fs/fs-patch-plan-approval.test.ts',
  'src/tools/os/fs/fs-write-retarget.test.ts',
  'src/tools/os/proc/proc-list-header.test.ts',
  'src/agent/progress/read-coverage.test.ts',
  'src/agent-profiles/profile-loader.test.ts',
  'src/skills/learning/experience-review.test.ts',
  'src/skills/learning/learned-journal.test.ts',
  'src/tools/os/git/git-log-capture.test.ts',

  'src/tools/os/git/git-configured-programs.test.ts',
  'src/tools/os/git/git-review-regressions.test.ts',
  'src/tools/os/git/git-arg-guard.test.ts',
  'src/tools/os/git/git-operands.test.ts',
  'src/tools/os/git/git-transport-guard.test.ts',
  'src/agent/step/step-batch-repair.test.ts',
  'src/error-reporting/grammar-failure-tag.test.ts',
  'src/error-reporting/upstream-reason-fingerprint.test.ts',
  'src/error-reporting/upstream-error-param.test.ts',
  'src/error-reporting/subscription-cli-expected.test.ts',
  // W15.3a: launcher advice and both filtered runner environments.
  'src/llm/provider/subscription-cli/cli-launcher-failures.test.ts',
  'src/llm/provider/subscription-cli/cli-path-boundaries.test.ts',
  'src/llm/provider/subscription-cli/cli-install-hint.test.ts',
  'src/llm/provider/subscription-cli/cli-exit-hint.test.ts',
  'src/llm/provider/subscription-cli/cli-child-env.test.ts',
  'src/error-reporting/socket-error.test.ts',
  'src/error-reporting/llm-failure-port-taken-tags.test.ts',
  'src/runtime/composition/llm-failure-context-port-taken.test.ts',
  'src/error-reporting/error-reporter-stdio-guard.test.ts',
  'src/llm/loopback-socket-mark.test.ts',
  'src/runtime/composition/runtime-tool-catalog.test.ts',
  'src/cli/runtime-tool-boundary.test.ts',
  'src/cli/usage-operator-native.test.ts',
  'src/sandbox/usage-operator-context.test.ts',
  'src/http/tool-consent-channel.test.ts',
  'src/sandbox/tool-runner-registry.test.ts',
  'src/sandbox/tool-runner-lifetime.test.ts',
  'src/sandbox/tool-runner-entry.test.ts',
  'src/sandbox/tool-runner.test.ts',
  'src/sandbox/tool-runner-payload.test.ts',
  'src/sandbox/tool-windows-job.test.ts',
  'src/runtime/message-origin-inventory.test.ts',
  'src/runtime/session-rewind-service.test.ts',
  'src/runtime/session-rewind-contract.test.ts',
  'src/tools/os/shell-command-guard/credential-coverage-doc.test.ts',
  'src/tools/os/shell-command-guard/credential-list-print.test.ts',
  'src/tools/os/shell-command-guard/credential-text-data.test.ts',
  'src/tools/os/shell/shell-credential-extra-consumers.test.ts',
  'src/tools/os/shell/shell-credential-text-flow.test.ts',
  'src/tools/os/shell/shell-credential-wrappers.test.ts',
  'src/tools/os/shell/shell-secrets-approval.test.ts',
  'src/tools/os/shell/shell-credential-xargs-input.test.ts',
  'src/tools/os/shell/shell-credential-xargs-semantics.test.ts',
  'src/tools/os/shell/shell-credential-compounds.test.ts',
  'src/tools/os/shell/shell-credential-literal-consent.test.ts',
  'src/tools/os/shell/shell-credential-literal-bypasses.test.ts',
  'src/tools/os/shell-command-guard/credential-no-literal.test.ts',
  'src/tools/os/shell/shell-credential-groups.test.ts',
  // W18.2a: canvas-only script diagnostics, budgets and owned publication.
  'src/tools/canvas/canvas-render.test.ts',
  'src/tools/canvas/canvas-script-check.test.ts',
  'src/tools/canvas/canvas-render-boundaries.test.ts',
  'src/tools/canvas/canvas-render-write-races.test.ts',
  'src/local-llm/core/core-process-identity-windows.test.ts',
  // W4.3a: whole-file PID safety and real Windows process tests.
  'src/local-llm/server/engine-pid-identity.test.ts',
  'src/local-llm/server/engine-child-registration.test.ts',
  'src/local-llm/server/engine-owned-child.test.ts',
  'src/local-llm/server/engine-owned-reclaim.test.ts',
  'src/local-llm/server/port-reclaim-provisional.test.ts',
  'src/local-llm/server/windows-engine-identity.test.ts',
  'src/local-llm/server/daemon-lifecycle-windows-stop.test.ts',
  'src/cli/models-stop-reused-pid.test.ts',
  'src/cli/models-fit-test-run.test.ts',
  'src/tui/local-models/local-models-orchestrator-pairing.test.ts',
  'src/tui/rewind/rewind-choice-state.test.ts',
  'src/tui/chat-orchestrator-rewind.test.ts',
  'src/local-llm/server/engine-registered-identity.test.ts',
  'src/local-llm/server/engine-registered-identity-native.test.ts',
  // W15.1: every launch regression is a whole-file critical check.
  'src/cli/launch-command.test.ts',
  'src/cli/launch-integrations.test.ts',
  'src/cli/launch-serve.test.ts',
  'src/cli/serve-refuse-approvals.test.ts',
  'src/cli/run-agent-headless.test.ts',
  'src/cli/run-headless-args.test.ts',
  'src/cli/run-output-safety.test.ts',
  'src/cli/run-output-schema.test.ts',
  'src/cli/run-json-events.test.ts',
  'src/cli/run-model-pin.test.ts',
  'src/cli/run-resume-session.test.ts',
  'src/cli/run-tool-filter.test.ts',
  'src/cli/run-headless-security.test.ts',
  'src/cli/run-input-private.test.ts',
  'src/cli/launch-security.test.ts',
  'src/cli/launch-consent.test.ts',
  'src/cli/launch-process.test.ts',
  'src/http/http-launch-binding.test.ts',
  // W20.1: offered Telegram grants retain their live gate and channel ownership.
  'src/approval/fanout-security-matrix.test.ts',
  'src/approval/turn-write-grants.test.ts',
  'src/runtime/composition/runtime-turn-service.test.ts',
  'src/approval/pending-grant-context.test.ts',
  'src/approval/persona-consent-native.test.ts',
  'src/approval/persona-consent.test.ts',
  // Persona host: inert OS identity fixtures, whole-file on Windows.
  'src/tui/goal/goal-commands.test.ts',
  'src/tui/persona-consent-host.test.ts',
  'src/tui/skills/plugin-command-slash.test.ts',
  'src/tui/skills/skill-slash-submit.test.ts',
  'src/channels/telegram/approval-bridge.test.ts',
  'src/channels/telegram/approval-bridge-question.test.ts',
  'src/channels/telegram/approval-bridge-grants.test.ts',
  'src/channels/telegram/approval-bridge-session-security.test.ts',
  'src/channels/telegram/approval-bridge-grant-policy.test.ts',
  'src/channels/telegram/approval-grant-context.test.ts',
  'src/channels/telegram/approval-owner.test.ts',
  'src/channels/channel-fork-point.test.ts',
  'src/channels/slack/slack-dm-origin.test.ts',
  'src/channels/approval-session-grants.test.ts',
  'src/channels/discord/discord-approval-bridge-grants.test.ts',
  'src/channels/discord/discord-catch-up.test.ts',
  'src/channels/discord/discord-message-cursor.test.ts',
  'src/channels/discord/discord-channel-catch-up.test.ts',
  'src/http/route-telegram-channel.test.ts',
  'src/channels/slack/slack-approval-bridge-grants.test.ts',
  'src/channels/msteams/msteams-approval-bridge-grants.test.ts',
  'src/channels/telegram/button-text.test.ts',
  'src/channels/telegram/telegram-channel.test.ts',
  // W15.3b: fixed subscription CLI notices across provider, agent and stream.
  'src/agent/agent-loop-cli-outdated.test.ts',
  'src/agent/cli-outdated-notice.test.ts',
  'src/http/cli-outdated-stream.test.ts',
  'src/llm/provider/subscription-cli/cli-outdated-mark.test.ts',
  // W18.1a: real Office publication receipts and request-isolated file frames.
  'src/http/office-file-frame.test.ts',
  'src/http/office-file-frame-security.test.ts',
  'src/http/office-file-stream.test.ts',
  // W18.1b: request-owned, approved and bounded slide previews.
  'src/http/tool-update-slide-frame.test.ts',
  'src/http/pptx-progress-security.test.ts',
  'src/http/pptx-progress-frames.test.ts',
  'src/http/pptx-progress-stream.test.ts',
  'src/tools/os/office/office-change-details.test.ts',
  'src/tools/os/office/office-publication.test.ts',
  'src/tools/os/pptx/pptx-slide-progress.test.ts',
  'src/tools/os/pptx/pptx-progress-security.test.ts',
  // W18.1c: measured fit and all four new layouts, whole-file checks.
  'src/tools/os/pptx/pptx-text-measure.test.ts',
  'src/tools/os/pptx/pptx-layout-render-extra.test.ts',
  'src/tools/os/pptx/pptx-text-fit-port.test.ts',
  'src/tools/os/pptx/pptx-layout-bounds.test.ts',
  'src/tools/os/pptx/pptx-review-regressions.test.ts',
  'src/prompt/pptx-catalog-stability.test.ts',
  'src/session/project-decisions.test.ts',
  'src/session/project-lock-retry.test.ts',
  'src/session/reply-version-store.test.ts',
  'src/http/reply-versions-projection.test.ts',
  'src/session/session-search-trashed.test.ts',
  'src/session/session-summary-trash.test.ts',
  'src/session/session-trash-list.test.ts',
  'src/session/session-trash-list-boundaries.test.ts',
  'src/session/session-incognito-legacy-array.test.ts',
  'src/session/session-trash-boundaries.test.ts',
  'src/http/route-session-rewind.test.ts',
  'src/http/route-session-rewind-lock.test.ts',
  'src/http/route-session-rewind-io.test.ts',
  'src/http/route-session-trashed.test.ts',
  'src/http/route-session-trash-boundaries.test.ts',
  'src/http/conversation-history-boundaries.test.ts',
  'src/http/route-session-trash-scope.test.ts',
  // W14.3a: terminal Trash admission and locked restore, whole files.
  'src/tui/rail-session-trash.test.ts',
  'src/tui/chat-orchestrator-steering.test.ts',
  'src/tui/submit-handler.test.ts',
  'src/tui/session-rail/session-search-trash.test.ts',
  'src/tui/session-trash/session-trash-command.test.ts',
  'src/tui/session-trash/session-trash-ordinal-snapshot.test.ts',
  'src/tui/session-trash/session-trash-boundaries.test.ts',
  'src/tui/commands/sessions-trash-routing.test.ts',
  'src/tui/commands/slash-command-handler.test.ts',
  'src/tui/menu/menu-registry.test.ts',
  'src/local-llm/core/core-process-identity.test.ts',
  // W2.3: durable file-trigger claims and owner handover.
  'src/tasks/task-file-trigger-claims.test.ts',
  'src/scheduler/file-trigger-handover.test.ts',
  'src/scheduler/scheduler-handover.test.ts',
  'src/http/launch-token.test.ts',
  'src/http/launch-runtime-boundaries.test.ts',
  // W14.1a: instruction accounting never exposes prompt content.
  'src/prompt/project-instruction-counts.test.ts',
  'src/memory/consolidator/tag-clusters.test.ts',
  // W11.2b: durable backoff, scoped paging and long-distill leases.
  'src/memory/consolidator/candidate-window.test.ts',
  'src/memory/consolidator/consolidation-state-store.test.ts',
  'src/memory/consolidator/consolidator-abstain-backoff.test.ts',
  'src/memory/consolidator/consolidation-lease.test.ts',
  'src/memory/consolidator/evolver-lease.test.ts',
  'src/memory/consolidator/w112b-import-regression.test.ts',
  'src/runtime/composition/runtime-memory-services.test.ts',
];
/** Whole files the native Windows gate runs. */
export const criticalFiles = [
  'src/tools/fusion/plan-checks.test.ts',
  'src/tools/os/screen/screen-windows-contract.test.ts',
  'src/tools/fusion/role-models-shared-provider.test.ts',
  // W5.1a: the credential verification seam is portable on Windows.
  'src/tools/verify/verify-credential-consent.test.ts',
  'src/tools/verify/credential-marker-integration.test.ts',
  'src/tools/verify/verify-credential-explicit-flag.test.ts',
  'src/tools/verify/verify-credential-literal-forms.test.ts',
  'src/tools/verify/verify-credential-placeholder-standalone.test.ts',
  'src/tools/fusion/plan-references.test.ts',
  'src/tools/fusion/plan-references-gate.test.ts',
  'src/tools/fusion/plan-reviewer.test.ts',
  'src/tools/fusion/plan-review-gate.test.ts',
  'src/tools/verify/run-verify.test.ts',
  'src/tools/fusion/branch-merge.test.ts',
  'src/tools/fusion/contract.test.ts',
  'src/tools/fusion/fanout-paths.test.ts',
  'src/tools/fusion/fusion-delegate.test.ts',
  'src/tools/fusion/fusion-delegate-project.test.ts',
  'src/tools/fusion/project-dispatch.test.ts',
  'src/tools/fusion/merge-gate.test.ts',
  'src/tools/fusion/syntax-pass.test.ts',
  'src/tools/fusion/worker-changes.test.ts',
  'src/tools/fusion/worker-diffstats.test.ts',
  'src/tools/fusion/run-resume-diffstats.test.ts',
  'src/tools/fusion/run-resume-judge-retry.test.ts',
  'src/tools/fusion/worker-runner.test.ts',
  'src/tools/fusion/worker-runner-core.test.ts',
  'src/tools/fusion/worker-runner-origin.test.ts',
  'src/tools/fusion/leg-speed.test.ts',
  'src/tools/fusion/cost-estimate.test.ts',
  'src/tools/fusion/worker-workspace.test.ts',
  'src/tools/verify/check-typescript-syntax.test.ts',
  'src/tools/verify/check-script-syntax.test.ts',
  'src/tools/verify/verify-isolation.test.ts',
  'src/tools/verify/verify-checks.test.ts',
  'src/tools/verify/verify-run-summary.test.ts',
  'src/tools/verify/verify-run-args.test.ts',
  'src/tools/verify/verify-import-consent.test.ts',
  'src/tools/verify/verify-marker-removal-consent.test.ts',
  'src/tools/verify/marker-declaration-consent.test.ts',
  'src/tools/verify/explicit-marker-consent.test.ts',
  'src/tools/verify/persistent-eval-consent.test.ts',
  'src/tools/verify/time-marker-consent.test.ts',
  'src/tools/verify/literal-marker-consent.test.ts',
  'src/tools/verify/literal-consumer-consent.test.ts',
  'src/tools/verify/textual-reset-consent.test.ts',
  'src/tools/verify/unexport-value-consent.test.ts',
  'src/tools/verify/marker-data-context.test.ts',
  'src/tools/verify/marker-reset-operation.test.ts',
  'src/tools/verify/heredoc-file-marker.test.ts',
  'src/tools/verify/known-marker-limits.test.ts',
  'src/tools/verify/interpreted-marker-consent.test.ts',
  'src/tools/verify/marker-comment-lexer.test.ts',
  'src/tools/verify/posix-ansi-comments.test.ts',
  'src/tools/verify/brace-marker-consent.test.ts',
  'src/tools/verify/brace-sequence-consent.test.ts',
  'src/tools/verify/marker-brace-overflow.test.ts',
  'src/tools/verify/list-marker-consent.test.ts',
  'src/tools/verify/marker-mention-controls.test.ts',
  'src/tools/verify/marker-read-status.test.ts',
  'src/tools/verify/ui-explicit-consent.test.ts',
  'src/tools/verify/compound-nameref-consent.test.ts',
  'src/tools/verify/wrapper-option-consent.test.ts',
  'src/tools/verify/nameref-marker-consent.test.ts',
  'src/tools/verify/fresh-environment-consent.test.ts',
  'src/tools/verify/identity-wrapper-consent.test.ts',
  'src/tools/verify/verify-privileged-agent-consent.test.ts',
  'src/tools/verify/safe-regex.test.ts',
  // Issue #113 phase 1: deterministic document and spreadsheet checks.
  'src/tools/verify/artifact-run.test.ts',
  'src/tools/verify/delivery-check.test.ts',
  'src/tools/verify/impeccable-check.test.ts',
  'src/tools/verify/document-check.test.ts',
  'src/tools/verify/spreadsheet-check.test.ts',
  'src/tools/verify/spreadsheet-e2e.test.ts',
  'src/tools/fusion/contract-check-egress.test.ts',
  // Issue #40: run folders' criteria facts and shots (paths), and the delegate seam.
  'src/tools/fusion/run-criteria.test.ts',
  'src/tools/fusion/fusion-delegate-criteria.test.ts',
  // Issue #74: a planned task is reviewed by its approved plan row's reviewer.
  'src/tools/fusion/fusion-delegate-plan-reviewer.test.ts',
  // Issue #104: gate check runs kept for the reviewer, evidence-only review, check spec keys.
  'src/tools/fusion/check-run-evidence.test.ts',
  'src/tools/fusion/check-run-record.test.ts',
  'src/tools/fusion/check-spec-key.test.ts',
  'src/tools/fusion/evidence-review.test.ts',
  // A plan row names a team member by identity: `codex-cli` is `codex-cli:default` (#98).
  'src/tools/fusion/project-plan-members.test.ts',
  // Issue #110: contract checks that cannot fail are refused before anything runs; weak ones are named; negative controls; criteria verified with reservations.
  'src/tools/fusion/contract-check-lint.test.ts',
  'src/tools/fusion/contract-check-lint-review.test.ts',
  'src/tools/fusion/fusion-delegate-check-lint.test.ts',
  'src/tools/fusion/contract-check-negative.test.ts',
  'src/tools/fusion/criteria-reservations.test.ts',
  // Issue #106: a fix round re-runs contract checks that passed on the reviewed version.
  'src/tools/fusion/regression-gate.test.ts',
  // Issue #102: execution evidence, recovery after a timed-out passing run, both verdicts, plan-task steering.
  'src/tools/fusion/execution-evidence.test.ts',
  'src/tools/fusion/timeout-recovery-guard.test.ts',
  'src/tools/fusion/both-verdicts.test.ts',
  'src/tools/fusion/director-takeover.test.ts',
  // Issue #100: bounded correction rounds, verify-only tasks, timeout recovery, review issues.
  'src/tools/fusion/milestone-correction.test.ts',
  'src/tools/fusion/review-issues.test.ts',
  'src/tools/fusion/timeout-recovery.test.ts',
  'src/tools/fusion/verify-only.test.ts',
  // Issue #98: milestone review gate, stall recovery, member identity.
  'src/tools/fusion/milestone-review-gate.test.ts',
  'src/tools/fusion/stall-recovery.test.ts',
  'src/tools/fusion/member-identity.test.ts',
  // Issue #95: stalled workers stopped on repeated identical writes, reviewer evidence per attempt.
  'src/tools/fusion/worker-repeated-writes.test.ts',
  'src/tools/fusion/attempt-evidence.test.ts',
  // Issue #87: run facts tied to their criterion text, and resume spend counted once.
  'src/tools/fusion/project-evidence-revision.test.ts',
  'src/tools/fusion/fusion-resume-accounting.test.ts',
  'src/tools/fusion/candidate-integration.test.ts',
  'src/tools/fusion/candidate-evidence.test.ts',
  'src/tools/fusion/candidate-path-references.test.ts',
  'src/tools/fusion/candidate-path-aliases.test.ts',
  'src/tools/fusion/candidate-copy-budget.test.ts',
  'src/tools/fusion/branch-workspace-copy-plan.test.ts',
  'src/tools/fusion/branch-private-git.test.ts',
  'src/tools/fusion/private-git-launch.test.ts',
  'src/tools/fusion/contract-check-authorization.test.ts',
  'src/tools/verify/verify-authorization.test.ts',
  'src/tools/verify/verify-cwd-sandbox.test.ts',
  'src/tools/verify/verify-page-local.test.ts',
  // Issue #53 (copy root below a broad folder) and the page-probe turn grant.
  'src/tools/verify/verify-copy-root.test.ts',
  'src/tools/verify/verify-turn-grant.test.ts',
  'src/tools/fusion/candidate-check-inputs.test.ts',
  'src/tools/verify/rebase-verify-workspace.test.ts',
  'src/tools/verify/rebase-verify-workspace-literals.test.ts',
  'src/tools/fusion/fusion-candidate.test.ts',
  'src/tools/fusion/delegate-descriptor.test.ts',
  'src/tools/fusion/dependency-readiness.test.ts',
  'src/tools/fusion/artifact-manifest.integration.test.ts',
  'src/tools/fusion/artifact-manifest-tasks.test.ts',
  'src/tools/fusion/artifact-evidence-output.test.ts',
  'src/tools/fusion/outcome-evidence.test.ts',
  'src/tools/fusion/candidate-outcomes.test.ts',
  'src/tools/fusion/candidate-receipt.test.ts',
  'src/tools/fusion/candidate-durability.test.ts',
  'src/tools/fusion/promotion-recovery.test.ts',
  'src/tools/fusion/branch-workspace-portability.test.ts',
  'src/tools/fusion/branch-workspace-dependency-links.test.ts',
  'src/tools/verify/verify-fail-closed.test.ts',
  'src/tools/fusion/fusion-delegate-concurrency.test.ts',
  'src/tools/fusion/outcome-report.test.ts',
  'src/tools/fusion/outcome-log.test.ts',
  'src/tools/fusion/measured-routing.test.ts',
  // W40.1: private SDK ownership, protocol and actual-sidecar regression.
  'sdk/typescript/src/agent.test.ts',
  'sdk/typescript/src/lifecycle.test.ts',
  'sdk/typescript/src/protocol-compat.test.ts',
  'sdk/typescript/src/real-sidecar.test.ts',
  ...externalCriticalFiles,
];
/** Additional whole-file regressions outside the exhaustively classified core directories. */
export const supplementalFiles = [
  'src/native/windows-process.test.ts',
  // Session visibility must distinguish preferred workers from worker identity.
  'src/session/session-worker-preference-visibility.test.ts',
  // #1819: real bootstrap live-session metadata lookup.
  'src/runtime/bootstrap-worker-depth.test.ts',
  // #1819: callerDepth unit cases cover identity versus operator preference.
  // Dispatch cases are in criticalFiles: fusion-delegate.test.ts; real
  // bootstrap coverage is classified immediately above.
  'src/session/fusion-worker-session.test.ts',
  // W15.4b: final child PATH and inert interpreter selection on the native host.
  'src/cli/launch-child-path.test.ts',
  // W15.4b: absolute PATH selection without cwd/mode/ACL restrictions.
  'src/cli/launch-binary-safety.test.ts',
  // W15.4b: operator selection precedes all credential/server activity.
  'src/cli/launch-bare.test.ts',
  // Native Windows PowerShell literal tokenizer and launch preview regressions.
  'src/cli/launch-powershell-literals.test.ts',
  // W15.4a: Windows preview and embedded credential boundaries.
  'src/cli/launch-print-env.test.ts',
  // W19.1: job grammar, transport agreement and session ownership.
  // Quiet SSE commitment and authorization after headers.
  'src/http/request-context-sse.test.ts',
  'src/llm/grammar/build-grammar.test.ts',
  'src/mcp/mcp-app-visibility.test.ts',
  'src/tools/os/shell/shell-job-calls.test.ts',
  'src/tools/os/shell/shell-jobs.test.ts',
  // Until: authorization/ownership/bounds and native pipe-only process tree.
  'src/tools/os/shell/shell-job-watch.test.ts',
  'src/tools/os/shell/shell-until-fork.test.ts',
  'src/tools/os/shell/shell-until.test.ts',
  // W8.1a: GitHub framing and the fork live parent/worker taint link.
  'src/tools/github/github-tools.test.ts',
  'src/approval/approval-gate-taint.test.ts',
  // W5.1c: imported stdio and remote MCP entries carry no source trust.
  'src/import/atomic-agent/import-mcp-disarm.test.ts',
  'src/approval/approval-gate-ask-every-level.test.ts',
  'src/tools/os/shell-command-guard/rules-credentials.test.ts',
  'src/tools/os/shell-command-guard/rules-encoded-exec.test.ts',
  'src/tools/os/shell/shell-ask-every-level.test.ts',
  'src/cli/diarize-admission.test.ts',
  'src/cli/diarize-command.test.ts',
  'src/tools/audio/diarize-install.test.ts',
  'src/tools/audio/diarize-recording.test.ts',
  'src/tools/audio/diarize-release.test.ts',
  'src/tools/audio/diarize-run-boundaries.test.ts',
  'src/tools/audio/diarize-run.test.ts',
  'src/tools/read-scope/reply-attachments.test.ts',
  'src/tui/commands/keys-help.test.ts',
  'src/tui/commands/queue-move-command.test.ts',
  'src/tui/queue-order.test.ts',
  'src/atomic-mail/agent-email-address.test.ts',
  'src/agent/step/window-fit-guard.test.ts',
  'src/error-reporting/failure-owner.test.ts',
  'src/error-reporting/provider-refusal-boundaries.test.ts',
  'src/error-reporting/person-refusal.test.ts',
  'src/llm/provider/openai/cloud-tools-unsupported.test.ts',
  'src/tui/chat/format-provider-refusal-for-chat.test.ts',
  'src/error-reporting/failure-owner-evidence.test.ts',
  'src/error-reporting/context-window-too-small-report.test.ts',
  'src/plugins/plugin-bundle.test.ts',
  'src/prompt/build-prompt-crowded-window.test.ts',
  'src/prompt/crowded-window.test.ts',
  'src/prompt/fit-pinned-conversation.test.ts',
  'src/runtime/llm-link-attempt-window-fit.test.ts',
  'src/tui/context/crowded-reply-reserve.test.ts',
  'src/cli/trace-command.test.ts',
  'src/runtime/turn-controller-busy-origins.test.ts',
  'src/i18n/i18n.test.ts',
  'src/tui/onboarding/onboarding-i18n.test.tsx',
  'src/tui/pet/pet-chip.test.tsx',
  'src/tui/pet/pet-inputs.test.ts',
  'src/tui/pet/pet-machine.test.ts',
  'src/tui/pet/pet-sprite.test.ts',
  'src/llm/provider/openai/ollama-cloud-relay.test.ts',
  'src/llm/provider/openai/openai-provider-think-tag-daemon.test.ts',
  'src/llm/provider/subscription-cli/vendor-node-options.test.ts',
  'src/llm/provider/subscription-cli/vendor-proxy-secrets.test.ts',
  'src/llm/provider/subscription-cli/vendor-operating-env.test.ts',
  'src/tools/os/shell-command-guard/marker-reset-scope.test.ts',
  'src/tools/os/shell-command-guard/marker-bindings-module.test.ts',
  'src/llm/provider/subscription-cli/vendor-cli-env.test.ts',
  'src/llm/provider/subscription-cli/version-preflight-boundaries.test.ts',
  'src/llm/provider/subscription-cli/cli-version-check.test.ts',
  'src/llm/provider/subscription-cli/version-probe-safety.test.ts',
  'src/runtime/vision-request.test.ts',
  'src/runtime/vision-text-main-parity.test.ts',
  'src/config/provider-mode-defaults.test.ts',
  'src/runtime/vision-shield-routing.test.ts',
  'src/llm/provider/llama-server/llama-server-vision-privacy.test.ts',
  'src/runtime/vision-real-turn.test.ts',
  'src/tools/vision/read-paths.test.ts',
  'src/tools/vision/load-image-races.test.ts',
  // Setup data-only redaction and manifest bounds.
  'src/setup-share/redact-setup-config.test.ts',
  'src/setup-share/redact-setup-nested.test.ts',
  'src/setup-share/setup-format-boundaries.test.ts',
  'src/setup-share/setup-nonenumerable.test.ts',
  'src/sidecar/payload-compatibility.test.ts',
  'src/sidecar/session-replacement.test.ts',
  // Canonical direct entry, built-process ping/shutdown and import isolation.
  'src/sidecar/direct-entry.test.ts',
  'src/sidecar/main-entry.test.ts',
  // Learning source labels are deterministic and portable.
  'src/skills/learning/local-content-sources.test.ts',
  'src/skills/learning/draft-preview-secrets.test.ts',
  // W16.1: current-chat history and bounded untrusted transcript reads.
  'src/tools/memory/conversation-history.test.ts',
  'src/tools/memory/conversation-history-contract.test.ts',
  'src/tools/memory/conversation-history-security.test.ts',
  'src/tools/memory/conversation-history-redaction.test.ts',
  'src/llm/provider/openai/credential-punctuation.test.ts',
  'src/runtime/ripgrep-resolver.test.ts',
  'src/tools/os/fs/fs-grep.test.ts',
  'src/session/project-receipts.test.ts',
  'src/runtime/composition/runtime-project.test.ts',
  'src/runtime/composition/runtime-repeated-empty-reporting.test.ts',
  'src/session/project-lessons.test.ts',
  'src/cli/project-lessons-command.test.ts',
  'src/runtime/tool-contract-composition.test.ts',
  'src/runtime/request-budget-notices.test.ts',
  'src/runtime/daily-budget-fallback.test.ts',
  // W27.1: local usage history, privacy/ownership, crash recovery and CLI boundary.
  'src/session/usage-history.test.ts',
  'src/session/usage-history-fork.test.ts',
  'src/session/usage-history-io.test.ts',
  'src/session/usage-history-v2.test.ts',
  'src/session/usage-history-report.test.ts',
  'src/session/usage-report.test.ts',
  'src/session/usage-report-fork.test.ts',
  'src/session/usage-report-args.test.ts',
  'src/session/usage-meter.test.ts',
  'src/cli/usage-command.test.ts',
  'src/cli/usage-command-boundaries.test.ts',
  'src/runtime/usage-history-privacy.test.ts',
  'src/runtime/usage-history-ownership.test.ts',
  'src/runtime/usage-tool-observer.test.ts',
  'src/runtime/composition/runtime-traces.test.ts',
  'src/http/route-usage.test.ts',
  'src/http/route-usage-owner.test.ts',
  'src/tui/commands/usage-history-command.test.ts',
  'src/tui/usage-operator-submit.test.ts',
  'src/runtime/side-question.test.ts',
  'src/agent/step/step-inference.test.ts',
  'src/runtime/composition/runtime-inference.test.ts',
  'src/runtime/llm-fallback-seam.test.ts',
  'src/runtime/incognito-sessions.test.ts',
  'src/config/config-file.test.ts',
  'src/runtime/request-budget-notice-frontends.test.ts',
  'src/sidecar/budget-notice.test.ts',
  'src/cli/fusion-recovery.test.ts',
  'src/agent/progress/test-command-key.test.ts',
  'src/import/handoff/handoff-source.test.ts',
  'scripts/run-windows-core-tests.test.ts',
  'scripts/upstream-census.test.ts',
  'scripts/upstream-import-status.test.ts',
  'scripts/w51b-review-parity-doc.test.ts',
  'scripts/e2e-artifacts.test.ts',
  'scripts/self-host-template.test.ts',
  'scripts/self-host-fork.test.ts',
  'scripts/contributor-forms.test.ts',
  'src/analytics/analytics-surface.test.ts',
  // Setup redaction follow-up, whole-file portable regression.
  'src/setup-share/setup-sharing-followups.test.ts',
  'src/tasks/task-store-open-failure.test.ts',
  'src/tasks/task-store.test.ts',
  'src/tasks/task-board.test.ts',
  'src/tasks/task-board-lanes.test.ts',
  'src/tasks/task-board-boundaries.test.ts',
  'src/tasks/task-board-comments.test.ts',
  'src/tasks/task-board-deps.test.ts',
  'src/tasks/task-board-lifecycle.test.ts',
  'src/cli/task-board-command.test.ts',
  'src/tools/tasks/tasks-board-card.test.ts',
  'src/http/route-task-board.test.ts',
  'src/http/route-task-board-boundaries.test.ts',
  'src/import/atomic-desktop/atomic-desktop-importer.test.ts',
  // Windows 64-bit file ids compared exactly (the importer refused a real source as the target).
  'src/import/atomic-desktop/same-dir.test.ts',
  'src/local-llm/server/daemon-lifecycle.test.ts',
  'src/local-llm/server/port-holder.test.ts',
  'src/cli/overnight-args.test.ts',
  'src/plugins/plugin-mcp.test.ts',
  'src/runtime/bootstrap.test.ts',
  'src/sandbox/os-sandbox-seccomp.test.ts',
  'src/sandbox/os-sandbox-sockets.test.ts',
  'src/sandbox/seccomp-unix-block.test.ts',
  'src/sandbox/command-runner-kill.test.ts',
  'src/sandbox/command-toolchain-env.test.ts',
  'src/sandbox/windows-system-executable.test.ts',
  'src/sandbox/kill-process-tree.test.ts',
  'src/sandbox/shell-invocation.test.ts',
  'src/llm/provider/subscription-cli/spawn-einval.test.ts',
  'src/llm/provider/subscription-cli/host-environment.test.ts',
  'src/llm/provider/subscription-cli/windows-cli-shim.test.ts',
  'src/llm/provider/subscription-cli/windows-wiring.test.ts',
  // W10.1: wire text, profile/grammar/parser/transport and actual TUI rendering.
  'src/llm/grammar/text-contract.test.ts',
  'src/llm/provider/openai/think-tag-safe.test.ts',
  'src/tui/chat/user-bubble.test.tsx',
  'src/tui/open-terminal-window.test.ts',
  'src/tui/components/logo-art.generated.test.ts',
  'src/tui/skills/skill-slash-live.test.tsx',
  'src/plugins/user-command-ownership.test.ts',
  'src/plugins/user-commands.test.ts',
  'src/tui/skills/command-review.test.ts',
  'src/runtime/own-command-route.test.ts',
  'src/tui/skills/user-command-slash.test.ts',
  'src/tui/skills/user-command-warnings.test.ts',
  'src/tui/skills/w91-user-commands-deferred.test.ts',
  'src/plugins/command-front-matter.test.ts',
  'src/tools/os/git/git-init.test.ts',
  'src/tools/os/git/git-mutation-approval.test.ts',
  'src/tools/os/screen/screen-capture.test.ts',
  'src/tools/os/shell/node-check-notice.test.ts',
  'src/tools/os/shell/shell.test.ts',
  'src/approval/read-scope-grants.test.ts',
  'src/approval/declined-in-turn.test.ts',
  'src/tools/read-scope/read-scope-approval.test.ts',
  'src/config/state-credential-paths.test.ts',
  'src/tools/read-scope/secret-directories.test.ts',
  'src/tools/read-scope/recursive-readers.test.ts',
  'src/tools/read-scope/padded-paths.test.ts',
  'src/tools/os/web/web-fetch-ssrf-guard-embedded.test.ts',
  'src/tools/os/web/web-guest-browser.test.ts',
  'src/tools/browser/file-url-scope.test.ts',
  'src/tools/browser/browser-approval-gate.test.ts',
  'src/tools/browser/browser-tools.test.ts',
  'src/tools/os/fs/fs-content-check.test.ts',
  'src/tools/os/fs/fs-missing-path.test.ts',
  'src/tools/os/fs/fs-locate-project.test.ts',
  'src/tracing/trace/trace-sink.test.ts',
  // Per-folder provider constraints (issue #33): the Windows path rules
  // (case, separators, \\?\, UNC, junctions) and worker policy stamps.
  'src/config/project-constraint-match.test.ts',
  'src/runtime/session-provider-policy.test.ts',
  'src/llm/fallback/provider-policy-fallback.test.ts',
  // Issue #98: --allow-command, its pinned exec and the unavailable
  // approval (issues #95/#96), with link cases skipped where links cannot
  // be made and POSIX-only cases (#!, executable bit) skipped on Windows.
  'src/cli/run-agent-approval.test.ts',
  'src/cli/run-allowed-command.test.ts',
  'src/cli/run-allowed-executable.test.ts',
  'src/tools/os/shell/shell-pinned-exec.test.ts',
  'src/approval/unavailable-in-turn.test.ts',
  // Issue #102: the real CLI with stdin closed must exit and close its
  // pipes (exit 3 at a gate, 0 otherwise), and a Core it starts must not
  // hold them; on Windows this is where an inherited handle would show.
  'src/cli/run-stdin-closed.test.ts',
  // Fusion document delivery from a fresh brief through the receipt archive.
  'src/cli/run-fusion-document.test.ts',
  // Issue #106: the run memory trace, written from both threads with one
  // append per line, and still sampled by its worker while the main loop spins.
  'src/cli/run-memory-trace.test.ts',
  'scripts/bump-version.test.ts',
  // Issue #106: the memory sampler's Windows path (one PowerShell loop, taskkill /T).
  'scripts/sample-run-memory.test.ts',
  'src/local-llm/catalog/catalog-sampling.test.ts',
  'src/local-llm/core/core-detached-handles.test.ts',
];
/**
 * Test files in coreDirectories deliberately outside the Windows gate: not yet
 * migrated for Windows portability, or not reliability-critical. A new test
 * file in those directories fails scopeDrift until it is added to one list.
 */
export const deferredFiles = [
  // Upstream's fusion tests arriving with the 6d1f14fcd merge (worker fit,
  // provide examples, outcome journal, files written): not yet run on the
  // Windows gate, so deferred until a Windows run promotes them.
  'src/tools/fusion/contract-example.test.ts',
  'src/tools/fusion/contract-waves-provided.test.ts',
  'src/tools/fusion/critical-path-fork.test.ts',
  'src/tools/fusion/critical-path.test.ts',
  'src/tools/fusion/outcome-journal.test.ts',
  'src/tools/fusion/outcome-summary.test.ts',
  'src/tools/fusion/worker-files-written.test.ts',
  'src/tools/fusion/worker-fit.test.ts',
  // Needs a launchable headless Chromium; skips without one.
  'src/tools/verify/run-page-real-browser.test.ts',
  // Pure rules (issue #40): criteria facts and the vision judge's prompt and answer.
  'src/tools/fusion/criteria-facts.test.ts',
  'src/tools/fusion/vision-judge.test.ts',
  'src/tools/fusion/artifact-manifest.test.ts',
  'src/tools/fusion/branch-diff.test.ts',
  'src/tools/fusion/branch-ignore-policy.test.ts',
  'src/tools/fusion/branch-isolation-safety.test.ts',
  'src/tools/fusion/branch-workspace-autocrlf.test.ts',
  'src/tools/fusion/branch-workspace-cancellation.test.ts',
  'src/tools/fusion/contract-checks.test.ts',
  'src/tools/fusion/contract-shape.test.ts',
  'src/tools/fusion/declared-files.test.ts',
  'src/tools/fusion/delegate-args.test.ts',
  'src/tools/fusion/escalation.test.ts',
  'src/tools/fusion/escalation-snapshot-pricing.test.ts',
  'src/tools/fusion/failure-breaker.test.ts',
  'src/tools/fusion/fusion-delegate.integration.test.ts',
  'src/tools/fusion/fusion-delegate.outcome-log.test.ts',
  'src/tools/fusion/fusion-delegate.watch.test.ts',
  'src/tools/fusion/judge.test.ts',
  'src/tools/fusion/local-grammar-smoke.test.ts',
  'src/tools/fusion/local-leg-health.test.ts',
  'src/tools/fusion/orchestrator-hints.test.ts',
  'src/tools/fusion/project-estimate.test.ts',
  'src/tools/fusion/project-gate-view.test.ts',
  'src/tools/fusion/project-plan-context.test.ts',
  'src/tools/fusion/project-surface.test.ts',
  'src/tools/fusion/project-tools.test.ts',
  'src/tools/fusion/project-lesson-propose.test.ts',
  // Pure rules (issue #111): the director's backlog tool, its fold and who sees it.
  'src/tools/fusion/project-backlog-tool.test.ts',
  // Pure views (issue #111): the backlog on the gate view, digest, text and plan result.
  'src/tools/fusion/project-backlog-view.test.ts',
  'src/tools/fusion/replan.test.ts',
  'src/tools/fusion/role-models.test.ts',
  'src/tools/fusion/run-checkpoint.test.ts',
  'src/tools/fusion/run-resume.test.ts',
  'src/tools/fusion/run-resume-details.test.ts',
  'src/tools/fusion/task-permits.test.ts',
  'src/tools/fusion/task-profiles.test.ts',
  'src/tools/fusion/task-tree.test.ts',
  'src/tools/fusion/team-routing.test.ts',
  'src/tools/fusion/turn-budget.test.ts',
  'src/tools/fusion/turn-receipt.subscription-cli.test.ts',
  'src/tools/fusion/turn-receipt.test.ts',
  'src/tools/fusion/worker-budgets.test.ts',
  'src/tools/fusion/worker-needs-input.test.ts',
  'src/tools/fusion/fusion-taint.test.ts',
  'src/tools/fusion/worker-prompt.test.ts',
  'src/tools/fusion/worker-queue-clock.test.ts',
  'src/tools/fusion/worker-reply-cap.test.ts',
  'src/tools/fusion/worker-result.test.ts',
  'src/tools/fusion/worker-self-check.test.ts',
  'src/tools/fusion/worker-steer.test.ts',
  'src/tools/fusion/worker-tool-policy.test.ts',
  'src/tools/fusion/worker-transport-renew.test.ts',
  'src/tools/fusion/worker-watch.test.ts',
  'src/tools/fusion/worker-watch-runner.test.ts',
  'src/tools/verify/check-css-syntax.test.ts',
  'src/tools/verify/check-html-syntax.test.ts',
  'src/tools/verify/check-language-syntax.test.ts',
  'src/tools/verify/terminal-app-hint.test.ts',
  'src/tools/verify/verify-run-guard.test.ts',
  'src/tools/verify/verify-run.test.ts',
  'src/tools/verify/verify-syntax.test.ts',
  'src/tools/verify/verify-workspace-copy.test.ts',
];

/** Test files in coreDirectories missing from both lists, stale entries, and double entries. */
export function scopeDrift(base = root) {
  const present = [...coreDirectories.flatMap(dir => {
    const abs = join(base, dir);
    return existsSync(abs) ? readdirSync(abs).filter(name => name.endsWith('.test.ts')).map(name => `${dir}/${name}`) : [];
  }), ...externalCriticalFiles.filter(path => existsSync(join(base, path)))].sort();
  const listed = new Set([...criticalFiles, ...deferredFiles]);
  return {
    unclassified: present.filter(path => !listed.has(path)),
    missing: [...listed].filter(path => !present.includes(path)).sort(),
    overlapping: criticalFiles.filter(path => deferredFiles.includes(path)),
  };
}

/** Additional inputs must exist once each and cannot evade core-directory classification. */
export function supplementalDrift(base = root, files = supplementalFiles) {
  const unique = [...new Set(files)];
  return {
    missing: unique.filter(path => !existsSync(join(base, path))).sort(),
    duplicated: unique.filter(path => files.indexOf(path) !== files.lastIndexOf(path)).sort(),
    insideCore: unique.filter(path => coreDirectories.some(dir => path.startsWith(`${dir}/`))).sort(),
  };
}

export function quarantinedGateFiles(registry) {
  const gateFiles = new Set([...criticalFiles, ...supplementalFiles]);
  return registry.filter(record => record.status === 'quarantined' && gateFiles.has(record.path)).map(record => record.path);
}

function main() {
  const state = mkdtempSync(join(tmpdir(), 'atomic-windows-core-state-'));
  try {
    for (const path of [...criticalFiles, ...supplementalFiles, 'eval-agents/vitest.hermetic.config.ts']) {
      if (!existsSync(join(root, path))) throw new Error(`Missing Windows core gate input: ${path}`);
    }
    const drift = scopeDrift();
    if (drift.unclassified.length || drift.missing.length || drift.overlapping.length) {
      throw new Error(`Windows core gate scope drift: ${JSON.stringify(drift)}; classify each file in criticalFiles or deferredFiles`);
    }
    const additional = supplementalDrift();
    if (Object.values(additional).some(paths => paths.length > 0)) {
      throw new Error(`Windows supplemental gate scope drift: ${JSON.stringify(additional)}`);
    }
    const registry = checkCi(root);
    if (quarantinedGateFiles(registry).length > 0) {
      throw new Error('Windows core regressions must not be quarantined');
    }
    const suites = [
      [...testArgs(registry), ...criticalFiles, ...supplementalFiles],
      ['run', '--config', 'eval-agents/vitest.hermetic.config.ts'],
    ];
    for (const args of suites) {
      // The gate runs one worker on a shared Windows runner, where tests that
      // spawn git or PowerShell take several times longer than elsewhere:
      // the same test passed in 4 s on one run and hit the default 15 s on
      // another. A wider per-test ceiling keeps those from flaking without
      // changing what they assert.
      const result = spawnSync(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), ...args, '--maxWorkers=1', `--testTimeout=${WINDOWS_GATE_TEST_TIMEOUT_MS}`, `--hookTimeout=${WINDOWS_GATE_TEST_TIMEOUT_MS}`], {
        cwd: root, stdio: 'inherit', env: { ...process.env, ATOMIC_AGENT_STATE_DIR: state },
      });
      if (result.error) throw result.error;
      if (result.signal) throw new Error(`Windows core suite terminated by ${result.signal}`);
      if (result.status !== 0) { process.exitCode = result.status ?? 1; break; }
    }
  } catch (error) {
    console.error(error.message); process.exitCode = 1;
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

// Run only as a script; tests import the scope lists and scopeDrift.
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) main();

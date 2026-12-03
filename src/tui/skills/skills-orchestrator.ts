import { randomBytes } from "node:crypto";
import { runtimeKnownSecrets } from "../../runtime/runtime-known-secrets.js";
import { projectDecisionOriginRefusal } from "../../sandbox/project-decision-origin.js";
import { learnedSkillScope } from "../../skills/learning/learn-scope.js";
import { isIncognitoSession } from "../../session/incognito.js";
import { rememberRenderedCommand } from "../../session/rendered-command-texts.js";
import { pluginSkillPart, setPluginPartEnabled } from "../../plugins/plugin-install.js";
import {
  ensureUserConfigFileSync,
  getConfig,
  resetConfigCache,
  writeUserConfigFileSync,
  type UserConfigFile,
} from "../../config/index.js";
import {
  browseClawHub,
  browseHub,
  ClawHubClient,
  commitStagedInstall,
  discardStagedInstall,
  filterHubEntries,
  GithubSkillClient,
  listStarterSkillNames,
  parseClawHubIdentifier,
  searchClawHub,
  searchSkillsSh,
  SkillsShClient,
  stageSkill,
  uninstallSkill,
  type HubSkillEntry,
  type SkillSourceKind,
  type SkillTap,
  type StagedSkillInstall,
} from "../../skills/index.js";
import { listPluginCommands, renderPluginCommand } from "../../plugins/plugin-commands.js";
import { listUserCommands, type UserCommandOptions } from "../../plugins/user-commands.js";
import { userCommandWarnings, type UserCommandWarning } from "./user-command-warnings.js";
import { realpathSync } from "node:fs";
import { assertVisibleCommandText, CommandReview, type ReviewedTurn } from "./command-review.js";
import { renderReviewedRule } from "../../session/reviewed-path-rule.js";
import { snapshotOwnCommand } from "./own-command-snapshot.js";
import { resolveSlashCommand } from "../commands/slash-commands.js";
import { isVerifiedOperatorProcess } from "../../sandbox/usage-operator-context.js";
import { resolveProjectConstraint } from "../../config/project-constraint-match.js";
import { getStateSecretPaths, getStateSecretDirectories } from "../../config/config-file.js";
import { findStateSecretReads } from "../../tools/read-scope/state-secrets.js";
import { isWithinWorkspace } from "../../skills/workspace-files.js";
import { maskSecrets } from "../../error-reporting/secret-detector.js";

import type { AgentRuntime } from "../../runtime/bootstrap.js";
import type { TuiEventBus } from "../tui-app.js";
import type { HubSkillRow } from "./skills-panel-state.js";
import { toSkillSummaryRows } from "./skills-summary.js";
import { formatDraftView, runLearnCommand, showPendingDraft, type LearnCommand } from "../../skills/learning/learn-command.js";
import { loadSkills } from "../../skills/skill-loader.js";
import { join } from "node:path";
import { takenSkillNames } from "../../skills/learning/learn-targets.js";
import { skillCuratorPaths } from "../../skills/curator/skill-curator-config.js";
import { createEmptySessionState, type SessionState } from "../../session/session-state.js";
import { setSkillDisabled as setWorkspaceSkillDisabled, setProjectSkillsEnabled } from "../../config/skill-policy-commands.js";
import { readUserConfigFileSync } from "../../config/config-file.js";

export interface SkillsOrchestratorOptions {
  currentSession?: () => SessionState | null;
  reviewRoute?: (id: string) => ReturnType<NonNullable<AgentRuntime["reviewOwnCommandRoute"]>> | undefined;
  /** Refresh cadence for the skills list. Defaults to 5_000 ms. */
  refreshIntervalMs?: number;
}

const DEFAULT_REFRESH_INTERVAL_MS = 5_000;

/**
 * Bridge between the Skills tab state slice and `runtime.skillRegistry`
 * + the user `config.json` denylist. The reducer never touches either
 * directly; every side-effecting operation enters here first and emits
 * actions on the bus so the reducer (and therefore the UI) stays
 * consistent.
 *
 * Responsibilities:
 *
 *  - Periodic refresh of `state.skillsPanel.rows` from
 *    `SkillRegistry.listAll()` (auto-refresh loop, opt-in by tab entry).
 *  - Loading the SKILL.md body for the detail view via
 *    `SkillRegistry.readBody`. Disabled skills cannot read body via the
 *    filtered `get()` path, so `openDetail` re-resolves the manifest
 *    path through `listAll()` instead.
 *  - Toggling skills on/off: write the new `skills.disabled` array into
 *    `config.json`, hot-apply it to `SkillRegistry` via
 *    `setDisabledNames`, and call `runtime.refreshSkills()` so the
 *    catalog/stable-prefix subscribers update.
 */
export class SkillsOrchestrator {
  private learnConfirmation?: {
    sessionId: string;
    scope: string;
    code: string;
    expiresAt: number;
    command: Extract<LearnCommand, { kind: "approve" }>;
  };
  private readonly reviewRoute: NonNullable<SkillsOrchestratorOptions["reviewRoute"]>;
  private readonly currentSession: () => SessionState | null;
  private refreshTimer: NodeJS.Timeout | null = null;
  private readonly refreshIntervalMs: number;
  /** Staged hub installs awaiting confirmation, keyed by identifier. */
  private readonly staged = new Map<string, StagedSkillInstall>();
  /**
   * Cached GitHub-tap catalog for the session. Populated on the first
   * browse and reused by every subsequent search so typing a query
   * filters locally (zero GitHub API calls). Cleared by an explicit
   * refresh (`r`). This is the primary guard against GitHub's
   * 60-req/hour unauthenticated rate limit. ClawHub (the primary source)
   * has generous limits and is queried live on every browse/search.
   */
  private githubCatalog: {
    entries: HubSkillEntry[];
    errors: Array<{ repo: string; error: string }>;
  } | null = null;
  /** Last plugin-command listing error, so a repeating failure is reported once. */
  private pluginCommandsError: string | null = null;
  /** Keys of the command-file warnings already shown (ATO-2773). */
  private readonly reportedCommandWarnings = new Set<string>();
  /** Memoised ClawHub client, rebuilt when the configured apiBase changes. */
  private clawHub: { client: ClawHubClient; apiBase: string } | null = null;
  private readonly skillsSh = new SkillsShClient();

  constructor(
    private readonly runtime: AgentRuntime,
    private readonly bus: TuiEventBus & { emit(action: unknown): void },
    options: SkillsOrchestratorOptions = {},
  ) {
    this.refreshIntervalMs =
      options.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS;
    this.reviewRoute = options.reviewRoute ?? (id => runtime.reviewOwnCommandRoute?.(id));
    this.currentSession = options.currentSession ?? (() => null);
  }

  workspace() {
    // Before the first message there is deliberately no persisted session.
    // Preview the same launch workspace without creating a chat as a side effect.
    const session = this.currentSession() ?? createEmptySessionState({
      id: "skills-preview", workingDir: this.runtime.capabilities.workingDir,
    });
    return this.runtime.getSessionWorkspace(session);
  }

  /** Validate live policy; the model still loads the body through skill.view. */
  prepareInvocation(name: string, input: string): string {
    const workspace = this.workspace();
    if (workspace) workspace.skills.assertAvailable(name);
    else {
      // Local mode: the boot registry is what the local prompt and skill.view see.
      if (this.runtime.skillRegistry.isDisabled(name)) throw new Error(`skill ${name} is disabled`);
      this.runtime.skillRegistry.get(name);
    }
    return `Use the ${JSON.stringify(name)} skill. Load its instructions with skill.view(${JSON.stringify({ name })}) before proceeding.`
      + (input ? `\n\n${input}` : "");
  }

  /** The installed-plugin renderer is separate from individual file review. */
  preparePluginCommand(name: string, args: string): string {
    const text = renderPluginCommand(this.runtime.config.paths.stateDir, name, args);
    rememberRenderedCommand(text, args);
    return text;
  }

  private readonly commandReview = new CommandReview();
  private reviewGeneration = 0;

  private userCommandOptions(includeProject = false): UserCommandOptions {
    const workingDir = this.currentSession()?.workingDir ?? this.runtime.capabilities.workingDir;
    return {stateDir: this.runtime.config.paths.stateDir, workingDir, includeProject};
  }

  private commandScope() {
    const session = this.currentSession();
    if (!session?.birthId || isIncognitoSession(session) || this.runtime.turnController.isBusy(session.id)
      || !isVerifiedOperatorProcess()) throw new Error("Own commands require an idle, identified chat in the operator terminal.");
    const stored = this.runtime.sessionStore.loadHeadlessResume(session.id);
    if (!stored || stored.birthId !== session.birthId || stored.workingDir !== session.workingDir) {
      throw new Error("The current public chat could not be verified.");
    }
    const folder = realpathSync.native(session.workingDir);
    if (folder !== session.workingDir) throw new Error("Open the canonical session folder to review a command.");
    return { session: session.id, birth: session.birthId, folder };
  }

  async reviewOwnCommand(input: string, send: (text: string, scope: ReviewedTurn) => void): Promise<void> {
    const generation = ++this.reviewGeneration;
    const message = (text: string) => this.bus.emit({type:"system_message", text});
    try {
      const selected = /^--rule\s+(\S+)\s+([\s\S]+)$/.exec(input.trim());
      const invocation = selected?.[2] ?? input;
      const [verb, ...rest] = invocation.trim().split(/\s+/);
      const scope = this.commandScope();
      if (!selected && verb === "confirm") {
        this.commandReview.consume(scope, rest.join(" "), send);
        return;
      }
      this.commandReview.clear();
      const options = this.userCommandOptions(true);
      const direct = selected !== null && verb === "--";
      const listed = direct ? {commands:[]} : listUserCommands(options);
      if (!verb) { message("Review with /own [--rule RULE_FILE] NAME [args]. Commands: " + listed.commands.map(c => c.name).join(", ")); return; }
      const command = listed.commands.find(c => c.name === verb.toLowerCase());
      if (!direct && (!command || resolveSlashCommand(command.name))) throw new Error("Own command is unavailable or uses a reserved name.");
      const admit = (path: string, source: boolean) => {
        const config = getConfig();
        if (resolveProjectConstraint(config, path) || (!source || command?.source === "project") && isWithinWorkspace(config.paths.stateDir, path)
          || findStateSecretReads("os.fs.read", {path}, {workingDir:scope.folder}, {stateDir:config.paths.stateDir,
            files:getStateSecretPaths(config.paths), secretDirectories:getStateSecretDirectories(config.paths.stateDir)}).length) {
          throw new Error("The referenced file requires separate read admission.");
        }
      };
      const checkText = (text: string) => {
        if (maskSecrets(text, runtimeKnownSecrets(getConfig())) !== text) throw new Error("The command contains protected text.");
      };
      const route = this.reviewRoute(scope.session);
      if (!route) throw new Error("The current model route cannot be reviewed.");
      assertVisibleCommandText(route.label);
      if (route.label.includes("\n") || Buffer.byteLength(route.label) > 1024) throw new Error("The current model route cannot be displayed.");
      checkText(route.label);
      const args = invocation.trim().slice(verb.length).trimStart();
      const snapshot = await snapshotOwnCommand(command ?? null, args, scope.folder, admit, checkText, selected?.[1]);
      const current = this.commandScope();
      if (generation !== this.reviewGeneration || current.session !== scope.session || current.birth !== scope.birth
        || current.folder !== scope.folder) return;
      const recheck = () => { route.recheck(); snapshot.recheck(); };
      recheck();
      const notifyMatch = () => {
        const selected = this.currentSession();
        if (selected?.id === scope.session && selected.birthId === scope.birth && selected.workingDir === scope.folder &&
            !isIncognitoSession(selected)) message("A matching file was observed for the reviewed rule in this turn.");
      };
      const rule = snapshot.rule && {selection:snapshot.rule, attached:snapshot.attached, recheck, notifyMatch};
      const preview = this.commandReview.stage(scope, snapshot.text, recheck, rule);
      const condition = rule ? "\n\nFor this turn, allow this rule as user data only after a matching file is read or written:\n" +
        `Source SHA-256 ${rule.selection.revision}\n` + renderReviewedRule(rule.selection.data) : "";
      message(`Review ${snapshot.key} · Turn route ${route.label}

${preview.text}${condition}

Submit this exact text with /own confirm ${preview.code}`);
    } catch (error) {
      if (generation !== this.reviewGeneration) return;
      this.commandReview.clear();
      message(error instanceof Error && !("code" in error) ? error.message : "The command file cannot be reviewed.");
    }
  }

  /**
   * Publish enabled plugin commands to the slash palette. Separate from the
   * skill scan so a broken plugin, or a failed skill scan, never hides the
   * other; a plugin that fails to read only loses its own commands.
   */
  private refreshPluginCommands(): void {
    try {
      const options = this.userCommandOptions();
      let listed: ReturnType<typeof listUserCommands>;
      try { listed = listUserCommands(options); }
      catch {
        listed = {commands:[], problems:[{file: options.stateDir, skipped:true, reason:"the command inventory is unavailable or exceeds its entry limit"}], diagnostics:[]};
      }
      this.reportUserCommandWarnings(userCommandWarnings(listed, options.workingDir));
      const own = listed.commands.map(c => ({ name: c.name, command: c.name,
        description: c.description, source: c.source, ...(c.argumentHint ? { argumentHint: c.argumentHint } : {}) }));
      const { commands } = listPluginCommands(this.runtime.config.paths.stateDir);
      this.bus.emit({
        type: "skills_plugin_commands_set",
        commands: [...own, ...commands.map(c => ({ name: c.name, command: c.command, description: c.description,
          ...(c.argumentHint ? { argumentHint: c.argumentHint } : {}) }))],
      });
      this.pluginCommandsError = null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Refresh runs on every palette open and every 5 s: report a failure once.
      if (msg !== this.pluginCommandsError) this.bus.emit({ type: "runtime_info", line: `plugin commands refresh failed: ${msg}` });
      this.pluginCommandsError = msg;
    }
  }

  /** ATO-2773: each skipped or half-read command file once, in the chat. */
  private reportUserCommandWarnings(warnings: readonly UserCommandWarning[]): void {
    for (const warning of warnings) {
      if (this.reportedCommandWarnings.has(warning.key)) continue;
      if (this.reportedCommandWarnings.size >= 256) return;
      this.reportedCommandWarnings.add(warning.key);
      this.bus.emit({ type: "system_message", text: warning.text, variant: "warn" });
    }
  }

  toggleWorkspaceSkill(name: string): void {
    try {
      const workspace = this.workspace();
      if (!workspace) return;
      const policy = readUserConfigFileSync(this.runtime.config.paths.userConfigFile)?.skills.cloudWorkspaces.find(p => p.workingDir === workspace.workingDir);
      setWorkspaceSkillDisabled(name, !policy?.disabled.includes(name), workspace.workingDir);
      this.refresh();
    } catch (error) { this.bus.emit({ type: "skills_error_set", error: String(error) }); }
  }

  toggleProjectSkills(): void {
    try {
      const workspace = this.workspace();
      if (!workspace) return;
      setProjectSkillsEnabled(workspace.workingDir, !workspace.skills.projectSkillsEnabled);
      this.refresh();
    } catch (error) { this.bus.emit({ type: "skills_error_set", error: String(error) }); }
  }

  /** Start the periodic refresh loop. Idempotent. */
  startAutoRefresh(): void {
    if (this.refreshTimer) return;
    this.refresh();
    this.refreshTimer = setInterval(
      () => this.refresh(),
      this.refreshIntervalMs,
    );
  }

  shutdown(): void {
    this.reviewGeneration++;
    this.commandReview.clear();
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    // Drop any temp dirs from staged-but-uncommitted installs.
    for (const staged of this.staged.values()) {
      void discardStagedInstall(staged);
    }
    this.staged.clear();
    this.githubCatalog = null;
    this.clawHub = null;
  }

  /** One-off refresh — dispatched on keypress `r` and after mutations. */
  refresh(): void {
    this.refreshPluginCommands();
    try {
      this.bus.emit({ type: "skills_refresh_started" });
      const workspace = this.workspace();
      if (workspace) {
        const rows = workspace.skills.entries.map(e => ({ name: e.record.manifest.name, description: e.record.manifest.description,
          version: e.record.manifest.version, source: e.record.source, disabled: e.disabledReasons.length > 0,
          disabledReasons: e.disabledReasons, sourcePath: e.record.manifestPath, sources: e.sources }));
        this.bus.emit({ type: "skills_refreshed", rows, at: Date.now(), workspace: workspace.workingDir, projectSkillsEnabled: workspace.skills.projectSkillsEnabled });
        this.bus.emit({ type: "skill_count_changed", count: rows.filter(row => !row.disabled).length, dropped: 0 });
        return;
      }
      const rows = toSkillSummaryRows(this.runtime.skillRegistry.listAll());
      this.bus.emit({ type: "skills_refreshed", rows, at: Date.now() });
      this.bus.emit({ type: "skill_count_changed", count: this.runtime.skillCatalog.length, dropped: this.runtime.skillCatalogDropped });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.bus.emit({ type: "skills_refresh_failed", error: msg });
      this.bus.emit({ type: "skill_count_changed", count: 0, dropped: 0 });
      this.bus.emit({
        type: "runtime_info",
        line: `skills refresh failed: ${msg}`,
      });
    }
  }

  /**
   * Open the detail view for `name`. Reads the manifest body even for
   * disabled skills — the filtered `get()` path would throw, so we go
   * through `listAll()` and `readFile` directly.
   */
  async openDetail(name: string): Promise<void> {
    const owner = this.currentSession()?.id;
    try {
      const workspace = this.workspace();
      if (workspace) {
        const entry = workspace.skills.entries.find(e => e.record.manifest.name === name);
        if (!entry) throw new Error(`skill ${name} not found`);
        this.bus.emit({ type: "skills_detail_opened", name, body: entry.body });
        return;
      }
      const all = this.runtime.skillRegistry.listAll();
      const entry = all.find((e) => e.record.manifest.name === name);
      if (!entry) {
        this.bus.emit({
          type: "runtime_info",
          line: `skill ${name} not found`,
        });
        return;
      }
      const body = await readManifestBody(entry.record.manifestPath);
      if (this.currentSession()?.id !== owner) return;
      this.bus.emit({ type: "skills_detail_opened", name, body });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.bus.emit({
        type: "runtime_info",
        line: `failed to open ${name}: ${msg}`,
      });
    }
  }

  /** Disable `name` if currently enabled, enable it otherwise. */
  async toggleSkill(name: string): Promise<void> {
    const isDisabled = readUserConfigFileSync(this.runtime.config.paths.userConfigFile)?.skills.disabled.includes(name) ?? this.runtime.skillRegistry.isDisabled(name);
    await this.setSkillDisabled(name, !isDisabled);
  }

  /**
   * Persist the `disabled` flag for `name` to `config.json`, hot-apply
   * it to the registry, and trigger `runtime.refreshSkills` so the
   * stable prefix subscribers rebuild.
   */
  async setSkillDisabled(name: string, disabled: boolean): Promise<void> {
    try {
      const pluginSkill = pluginSkillPart(name);
      if (pluginSkill) {
        if (!setPluginPartEnabled(this.runtime.config.paths.stateDir, pluginSkill.plugin, pluginSkill.part, !disabled)) {
          throw new Error(`plugin not installed: ${pluginSkill.plugin}`);
        }
        this.bus.emit({ type: "skills_toggle_settled", name, disabled });
        this.bus.emit({ type: "runtime_info", line: disabled ? `skill disabled: ${name}` : `skill enabled: ${name}` });
        await this.runtime.refreshSkills();
        this.refresh();
        return;
      }
      const path = this.runtime.config.paths.userConfigFile;
      const file = ensureUserConfigFileSync(path);
      const current = new Set(file.skills.disabled);
      const wasDisabled = current.has(name);
      if (disabled && wasDisabled) return;
      if (!disabled && !wasDisabled) return;
      if (disabled) current.add(name);
      else current.delete(name);
      const nextDisabled = Array.from(current).sort();
      const updated: UserConfigFile = {
        ...file,
        skills: { ...file.skills, disabled: nextDisabled },
      };
      writeUserConfigFileSync(path, updated);
      resetConfigCache();
      this.runtime.skillRegistry.setDisabledNames(nextDisabled);
      this.bus.emit({ type: "skills_toggle_settled", name, disabled });
      this.bus.emit({
        type: "runtime_info",
        line: disabled ? `skill disabled: ${name}` : `skill enabled: ${name}`,
      });
      // Rebuild the catalog + stable prefix consumers so the LLM no
      // longer sees the disabled skill (or starts seeing it again).
      await this.runtime.refreshSkills();
      this.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.bus.emit({ type: "skills_error_set", error: msg });
      this.bus.emit({
        type: "runtime_info",
        line: `toggle ${name} failed: ${msg}`,
      });
    }
  }

  /**
   * Open the uninstall confirmation for `name`. Removal is scoped to the
   * global skills dir (project-local skills are managed in the repo), so
   * a project-only skill is rejected with a hint instead of opening the
   * modal. Flags bundled starters so the modal can warn that they re-seed
   * on the next boot.
   */
  async requestRemove(name: string): Promise<void> {
    const owner = this.currentSession()?.id;
    const entry = this.workspace()?.skills.entries.find(e => e.record.manifest.name === name) ?? this.runtime.skillRegistry
      .listAll()
      .find((e) => e.record.manifest.name === name);
    if (!entry) {
      this.bus.emit({ type: "runtime_info", line: `skill ${name} not found` });
      return;
    }
    if (entry.record.source !== "global") {
      this.bus.emit({
        type: "runtime_info",
        line: `${name} is a project-local skill — disable it here or remove ${entry.record.rootDir}`,
      });
      return;
    }
    let isStarter = false;
    try {
      isStarter = (await listStarterSkillNames()).has(name);
    } catch {
      // Treat an unresolved starter tree as "not a starter" — the warning
      // is advisory, never load-bearing.
    }
    if (this.currentSession()?.id !== owner) return;
    this.bus.emit({
      type: "skills_remove_confirm_opened",
      confirm: {
        name,
        source: entry.record.source,
        isStarter,
        submitting: false,
        error: null,
      },
    });
  }

  /**
   * `/learn` (ATO-67): list what the experience review saved and the
   * drafts pending review, undo one change, approve or discard a draft.
   * An undo or an approve changes a skill folder, so the registry and the
   * stable prefix are rebuilt after it like after an uninstall.
   */
  async runLearnCommand(command: LearnCommand): Promise<void> {
    const paths = this.runtime.config.paths;
    const session = this.currentSession();
    if (!session || isIncognitoSession(session)) {
      delete this.learnConfirmation;
      this.bus.emit({ type: "system_message", text: "Open a regular chat in this folder to review learned skills." });
      return;
    }
    const scope = learnedSkillScope(paths.stateDir, session.projectRef?.folder ?? session.workingDir);
    const message = (text: string) => this.bus.emit({ type: "system_message", text });
    const activationRefusal = () => {
      const current = this.currentSession();
      if (!current || current.id !== session.id || current.workingDir !== session.workingDir || current.projectRef?.folder !== session.projectRef?.folder || isIncognitoSession(current)) return "The current chat changed. Review the draft again.";
      if (this.runtime.turnController.isBusy(session.id) || this.runtime.sessionStore.liveFolderTurn(scope.folder)) return "A turn is running in this folder. Wait for it to finish.";
      return projectDecisionOriginRefusal();
    };
    if (command.kind === "approve") {
      delete this.learnConfirmation;
      const refusal = activationRefusal();
      if (refusal) { message(refusal); return; }
      try {
        const view = await showPendingDraft({ ...scope, knownSecrets: () => runtimeKnownSecrets(this.runtime.config) }, command.id);
        if (!view) { message("The draft is no longer available."); return; }
        if (this.currentSession()?.id !== session.id) return;
        if (view.fingerprint !== command.fingerprint) {
          message("The draft changed since review.\n\n" + formatDraftView(view, "/learn"));
          return;
        }
        const code = randomBytes(8).toString("hex");
        this.learnConfirmation = { sessionId: session.id, scope: scope.stateDir, code, expiresAt: Date.now() + 120_000, command };
        message(`${formatDraftView(view, "/learn")}\n\nTo activate this draft, confirm with /learn confirm ${code}.`);
      } catch (error) {
        message(error instanceof Error ? error.message : String(error));
      }
      return;
    }
    let confirmedDraft: Extract<LearnCommand, { kind: "approve" }> | undefined;
    if (command.kind === "confirm") {
      const pending = this.learnConfirmation;
      delete this.learnConfirmation;
      if (!pending || pending.code !== command.confirmation || pending.sessionId !== session.id ||
          pending.scope !== scope.stateDir || Date.now() > pending.expiresAt) {
        message("The confirmation expired or does not match. Review the draft again.");
        return;
      }
      confirmedDraft = pending.command;
      command = confirmedDraft;
    }
    const result = await runLearnCommand(command, {
      knownSecrets: () => runtimeKnownSecrets(this.runtime.config),
      ...scope,
      activationRefusal,
      ...(confirmedDraft ? { confirmedDraft } : {}),
      takenNames: async () => {
        const { skills } = await loadSkills({
          globalDir: paths.globalSkillsDir,
          projectDir: join(scope.folder, paths.projectSkillsDirName),
        });
        const global = this.runtime.skillRegistry.listAll().map(e => e.record).filter(record => record.source === "global");
        return takenSkillNames({
          records: [...global, ...skills],
          starterNames: await listStarterSkillNames(),
          globalSkillsDir: scope.skillsDir,
          archiveDir: skillCuratorPaths(scope.stateDir).archiveDir,
        });
      },
    });
    if (this.currentSession()?.id !== session.id) return;
    this.bus.emit({ type: "system_message", text: result.text });
    if (!result.skillsChanged) return;
    try {
      await this.runtime.refreshSkills();
      this.refresh();
    } catch (err) {
      this.bus.emit({ type: "runtime_info", line: `skills refresh failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  /**
   * Delete the global skill directory for `name`, drop any stale entry
   * from `skills.disabled`, then rebuild the registry + stable-prefix
   * consumers. On failure the modal stays open with the error so the
   * operator can retry or cancel.
   */
  async confirmRemove(name: string): Promise<void> {
    this.bus.emit({ type: "skills_remove_submitting" });
    try {
      const globalDir = this.runtime.config.paths.globalSkillsDir;
      const result = await uninstallSkill(globalDir, name);
      if (!result.removed) {
        this.bus.emit({
          type: "skills_remove_failed",
          error: `not installed globally: ${name}`,
        });
        return;
      }
      this.pruneDisabledEntry(name);
      this.bus.emit({ type: "skills_remove_confirm_closed" });
      this.bus.emit({ type: "runtime_info", line: `skill removed: ${name}` });
      await this.runtime.refreshSkills();
      this.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.bus.emit({ type: "skills_remove_failed", error: msg });
    }
  }

  /**
   * Remove `name` from `config.json` `skills.disabled` (if present) and
   * hot-apply the new denylist to the registry. A no-op when the skill
   * was not disabled. Keeps the config from accumulating dangling entries
   * for skills that no longer exist on disk.
   */
  private pruneDisabledEntry(name: string): void {
    const path = this.runtime.config.paths.userConfigFile;
    const file = ensureUserConfigFileSync(path);
    if (!file.skills.disabled.includes(name)) return;
    const nextDisabled = file.skills.disabled.filter((n) => n !== name);
    const updated: UserConfigFile = {
      ...file,
      skills: { ...file.skills, disabled: nextDisabled },
    };
    writeUserConfigFileSync(path, updated);
    resetConfigCache();
    this.runtime.skillRegistry.setDisabledNames(nextDisabled);
  }

  /** Open the hub view and browse the configured taps (uses the cache). */
  async openHub(): Promise<void> {
    this.bus.emit({ type: "skills_hub_opened" });
    await this.runBrowse(null, { force: false });
  }

  /** Re-browse the configured taps from GitHub, bypassing the cache. */
  async refreshHub(): Promise<void> {
    await this.runBrowse(null, { force: true });
  }

  /**
   * Search the configured taps for `query`. Filters the cached catalog
   * locally — only the first load (or an explicit refresh) hits GitHub.
   */
  async searchHub(query: string): Promise<void> {
    this.bus.emit({ type: "skills_hub_opened" });
    if (query.length > 0) {
      this.bus.emit({ type: "skills_hub_query_changed", query });
    }
    await this.runBrowse(query, { force: false });
  }

  /**
   * Browse/search both sources and merge. ClawHub (the primary registry)
   * leads the list; GitHub-tap matches (curated official repos) follow.
   * Each source is fetched independently so one failing does not blank
   * the other — partial results plus a combined error note are emitted.
   */
  private async runBrowse(
    query: string | null,
    opts: { force: boolean },
  ): Promise<void> {
    this.bus.emit({ type: "skills_hub_loading", loading: true });
    const trimmed = query?.trim() ?? "";
    const errors: string[] = [];

    const clawEntries = await this.loadClawHub(trimmed).catch((err) => {
      errors.push(
        `clawhub: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [] as HubSkillEntry[];
    });
    // skills.sh has no browse, only search. Its failure is a warning in
    // the log line, never a hub error.
    const shEntries = await searchSkillsSh(this.skillsSh, trimmed, {
      warn: (line) => this.bus.emit({ type: "runtime_info", line }),
    });

    let githubEntries: HubSkillEntry[] = [];
    try {
      const { entries, errors: tapErrors } = await this.loadGithubCatalog(
        opts.force,
      );
      githubEntries =
        trimmed.length > 0 ? filterHubEntries(entries, trimmed) : entries;
      const tapErr = formatTapErrors(tapErrors);
      if (tapErr) errors.push(tapErr);
    } catch (err) {
      errors.push(
        `github: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const merged = [...clawEntries, ...shEntries, ...githubEntries];
    if (merged.length === 0 && errors.length > 0) {
      this.bus.emit({
        type: "skills_hub_results",
        rows: [],
        error: errors.join("; "),
      });
      this.bus.emit({
        type: "runtime_info",
        line: `skill hub failed: ${errors.join("; ")}`,
      });
      return;
    }
    this.bus.emit({
      type: "skills_hub_results",
      rows: merged.map(toHubRow),
      error: errors.length > 0 ? errors.join("; ") : null,
    });
  }

  /**
   * ClawHub portion of a browse/search. With a query, run a server-side
   * relevance search; otherwise list the popular catalog page. Returns an
   * empty list (no API call) when ClawHub is disabled in config.
   */
  private async loadClawHub(query: string): Promise<HubSkillEntry[]> {
    const cfg = getConfig().skills.clawhub;
    if (!cfg.enabled) return [];
    const client = this.getClawHubClient(cfg.apiBase);
    if (query.length > 0) {
      return searchClawHub(client, query, {
        limit: cfg.browseLimit,
        nonSuspiciousOnly: cfg.nonSuspiciousOnly,
      });
    }
    return browseClawHub(client, {
      limit: cfg.browseLimit,
      sort: "recommended",
      nonSuspiciousOnly: cfg.nonSuspiciousOnly,
    });
  }

  private getClawHubClient(apiBase: string): ClawHubClient {
    if (this.clawHub && this.clawHub.apiBase === apiBase) {
      return this.clawHub.client;
    }
    const client = new ClawHubClient({ apiBase });
    this.clawHub = { client, apiBase };
    return client;
  }

  /**
   * Return the GitHub-tap catalog, fetching only when the cache is empty
   * or `force` is set. A cache hit makes search/filter instant and free
   * of API calls (GitHub's unauthenticated limit is 60/hour).
   */
  private async loadGithubCatalog(force: boolean): Promise<{
    entries: HubSkillEntry[];
    errors: Array<{ repo: string; error: string }>;
  }> {
    const taps = this.configuredTaps();
    if (taps.length === 0) return { entries: [], errors: [] };
    if (!force && this.githubCatalog) return this.githubCatalog;
    const client = new GithubSkillClient();
    const result = await browseHub(client, taps);
    this.githubCatalog = result;
    return result;
  }

  /**
   * Open the pre-install card for a hub row. For ClawHub rows it fetches
   * the full SKILL.md from the registry detail endpoint (no ZIP download
   * yet) so the operator can review the skill before committing. GitHub
   * rows have no such endpoint, so the card shows catalog metadata only
   * and notes that the body is fetched at install time.
   */
  async openHubCard(row: HubSkillRow): Promise<void> {
    if (row.source !== "clawhub") {
      this.bus.emit({
        type: "skills_hub_card_opened",
        card: {
          identifier: row.identifier,
          source: row.source,
          name: row.name,
          repo: row.repo,
          description: row.description,
          version: row.version,
          downloads: row.downloads,
          body: null,
          bodyError:
            row.source === "skills.sh"
              ? "preview unavailable for skills.sh rows (SKILL.md is pulled from GitHub at install)"
              : "preview unavailable for GitHub taps (SKILL.md is pulled at install)",
        },
      });
      return;
    }
    this.bus.emit({ type: "skills_hub_card_loading", loading: true });
    const cfg = getConfig().skills.clawhub;
    const client = this.getClawHubClient(cfg.apiBase);
    let body: string | null = null;
    let bodyError: string | null = null;
    try {
      const ref = parseClawHubIdentifier(row.identifier);
      const detail = await client.getSkillDetail({
        slug: ref.slug,
        owner: ref.owner,
      });
      body = detail.skillMd.length > 0 ? detail.skillMd : null;
      if (body === null) bodyError = "no SKILL.md published for this skill";
    } catch (err) {
      bodyError = err instanceof Error ? err.message : String(err);
    }
    this.bus.emit({
      type: "skills_hub_card_opened",
      card: {
        identifier: row.identifier,
        source: row.source,
        name: row.name,
        repo: row.repo,
        description: row.description,
        version: row.version,
        downloads: row.downloads,
        body,
        bodyError,
      },
    });
  }

  /**
   * Stage the skill at `identifier`. On a clean scan the install commits
   * immediately; otherwise a confirmation modal is opened and the staged
   * handle is held until the operator confirms or cancels.
   */
  async installFromHub(
    identifier: string,
    source?: SkillSourceKind,
  ): Promise<void> {
    this.bus.emit({ type: "skills_install_loading", loading: true });
    try {
      const cfg = getConfig().skills.clawhub;
      const staged = await stageSkill({
        identifier,
        source,
        clawHubClient: this.getClawHubClient(cfg.apiBase),
      });
      if (staged.scan.verdict === "ok") {
        await this.commitStaged(staged);
        return;
      }
      this.staged.set(identifier, staged);
      this.bus.emit({
        type: "skills_install_confirm_opened",
        confirm: {
          identifier,
          verdict: staged.scan.verdict,
          findings: staged.scan.findings,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Surface the failure on the Skills tab itself (the card/hub view)
      // — emitting only a `runtime_info` chat line left the operator with
      // no feedback while on the Skills tab.
      this.bus.emit({ type: "skills_install_failed", error: msg });
      this.bus.emit({
        type: "runtime_info",
        line: `install ${identifier} failed: ${msg}`,
      });
    }
  }

  /** Commit a staged install awaiting confirmation. */
  async confirmInstall(identifier: string): Promise<void> {
    const staged = this.staged.get(identifier);
    if (!staged) {
      this.bus.emit({ type: "skills_install_confirm_closed" });
      return;
    }
    this.staged.delete(identifier);
    this.bus.emit({ type: "skills_install_loading", loading: true });
    try {
      await this.commitStaged(staged);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.bus.emit({ type: "skills_install_confirm_closed" });
      this.bus.emit({
        type: "runtime_info",
        line: `install ${identifier} failed: ${msg}`,
      });
    }
  }

  /** Discard a staged install awaiting confirmation. */
  async cancelInstall(identifier: string): Promise<void> {
    const staged = this.staged.get(identifier);
    if (staged) {
      this.staged.delete(identifier);
      await discardStagedInstall(staged);
    }
    this.bus.emit({ type: "skills_install_confirm_closed" });
    this.bus.emit({
      type: "runtime_info",
      line: `install cancelled: ${identifier}`,
    });
  }

  private async commitStaged(staged: StagedSkillInstall): Promise<void> {
    const result = await commitStagedInstall(staged, {
      targetRoot: this.runtime.config.paths.globalSkillsDir,
      force: true,
    });
    this.bus.emit({ type: "skills_install_confirm_closed" });
    this.bus.emit({ type: "skills_hub_closed" });
    this.bus.emit({
      type: "runtime_info",
      line: `installed ${result.manifest.name} (v${result.manifest.version}) from ${staged.identifier}`,
    });
    await this.runtime.refreshSkills();
    this.refresh();
  }

  private configuredTaps(): SkillTap[] {
    return getConfig().skills.taps.map((repo) => ({ repo, path: "" }));
  }
}

function toHubRow(entry: HubSkillEntry): HubSkillRow {
  return {
    identifier: entry.identifier,
    name: entry.name,
    description: entry.description,
    version: entry.version,
    repo: entry.repo,
    source: entry.source,
    downloads: entry.downloads,
  };
}

function formatTapErrors(
  errors: ReadonlyArray<{ repo: string; error: string }>,
): string | null {
  if (errors.length === 0) return null;
  return errors.map((e) => `${e.repo}: ${e.error}`).join("; ");
}

async function readManifestBody(manifestPath: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  const { parseSkillFile } = await import("../../skills/skill-manifest.js");
  const content = await readFile(manifestPath, "utf8");
  return parseSkillFile(content).body;
}

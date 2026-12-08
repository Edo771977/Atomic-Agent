import { literalRuntimeMessage } from "../../mentions/mention-block.js";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { installPluginFromDir } from "../../plugins/plugin-install.js";
import { resetPluginCache } from "../../plugins/plugin-runtime.js";
import { writeClaudePlugin } from "../../plugins/plugin-test-helpers.js";
import type { AgentRuntime } from "../../runtime/bootstrap.js";
import { userTurn, steeredUserTurn } from "../../session/conversation-turn.js";
import { userNamedPaths } from "../../tools/read-scope/read-scope-roots.js";
import { SkillsOrchestrator } from "./skills-orchestrator.js";
import { mentionTokens } from "../file-mentions/expand-mentions.js";
import { describe, expect, it, vi } from "vitest";
import { createInitialTuiState } from "../tui-state.js";
import { fakeSession } from "../test-fixtures.js";
import {
  filterSlashCommands,
  pluginSlashCommands,
  resolveSlashCommand,
  skillSlashCommands,
  SLASH_COMMANDS,
} from "../commands/slash-commands.js";
import { dispatchSlashCommand } from "../commands/slash-command-handler.js";
import { handleEditorSubmit } from "../submit-handler.js";
import { reduceTuiState as tuiReducer } from "../agent-event-reducer.js";
import type { PluginCommandRow, SkillSummaryRow } from "./skills-panel-state.js";

const plugin = (name: string, description = name, argumentHint?: string): PluginCommandRow => ({
  name,
  command: name.slice(name.indexOf(":") + 1),
  description,
  ...(argumentHint ? { argumentHint } : {}),
});

function state(commands: readonly PluginCommandRow[]) {
  return tuiReducer(createInitialTuiState(fakeSession()), { type: "skills_plugin_commands_set", commands });
}

describe("plugin commands in the slash palette", () => {
  it("lists plugin commands in local mode with the bare alias when it is free", () => {
    const s = state([plugin("tools:review", "Review code", "<file>"), plugin("tools:commit")]);
    const commands = skillSlashCommands(s.skillsPanel);
    expect(commands).toEqual([
      { name: "tools:review", description: "Review code <file>", aliases: ["review"], pluginCommand: "tools:review" },
      { name: "tools:commit", description: "tools:commit", aliases: ["commit"], pluginCommand: "tools:commit" },
    ]);
    expect(resolveSlashCommand("review", commands)?.pluginCommand).toBe("tools:review");
    expect(filterSlashCommands("review", commands).map(c => c.name)).toContain("tools:review");
  });

  it("never lets a plugin command shadow a built-in, a skill or another plugin's command", () => {
    const builtin = SLASH_COMMANDS[0]!.name;
    const skillRow: SkillSummaryRow = { name: "deploy", description: "skill", source: "project", version: "1", disabled: false };
    const skills = [{ name: "deploy", description: "skill", skillName: "deploy" }];
    const commands = pluginSlashCommands([
      plugin(`a:${builtin}`),
      plugin("a:deploy"),
      plugin("a:lint"),
      plugin("b:lint"),
    ], skills);
    expect(commands.map(c => [c.name, c.aliases ?? []])).toEqual([
      [`a:${builtin}`, []],
      ["a:deploy", []],
      ["a:lint", []],
      ["b:lint", []],
    ]);
    expect(resolveSlashCommand(builtin, commands)?.pluginCommand).toBeUndefined();

    const s = createInitialTuiState(fakeSession());
    s.skillsPanel = { ...s.skillsPanel, workspace: "/work", rows: [skillRow], pluginCommands: [plugin("a:deploy")] };
    expect(resolveSlashCommand("deploy", skillSlashCommands(s.skillsPanel))?.skillName).toBe("deploy");
  });

  it("dispatches a plugin command with its raw arguments", () => {
    const commands = pluginSlashCommands([plugin("tools:review")]);
    expect(dispatchSlashCommand(`/review src/a.ts "only tests"`, commands).pluginCommandInvocation)
      .toEqual({ name: "tools:review", args: `src/a.ts "only tests"` });
    expect(dispatchSlashCommand("/tools:review", commands).pluginCommandInvocation)
      .toEqual({ name: "tools:review", args: "" });
  });

  it("sends the rendered template as the user's message", () => {
    const s = state([plugin("tools:review")]);
    const callbacks = { onApprovalDecision() {}, onAbort() {}, onQuit() {},
      onMessageSubmitted: vi.fn(), preparePluginCommand: vi.fn(() => "Review src/a.ts") };
    handleEditorSubmit("/review src/a.ts", s, vi.fn(), callbacks);
    expect(callbacks.preparePluginCommand).toHaveBeenCalledWith("tools:review", "src/a.ts");
    expect(callbacks.onMessageSubmitted).toHaveBeenCalledWith("Review src/a.ts");
  });

  it("reports a command that can no longer run instead of sending it", () => {
    const s = state([plugin("tools:review")]);
    const dispatch = vi.fn();
    const callbacks = { onApprovalDecision() {}, onAbort() {}, onQuit() {},
      onMessageSubmitted: vi.fn(), onSkillsRefreshRequested: vi.fn(),
      preparePluginCommand: vi.fn(() => { throw new Error("plugin command /tools:review is turned off"); }) };
    handleEditorSubmit("/tools:review", s, dispatch, callbacks);
    expect(callbacks.onMessageSubmitted).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({ type: "system_message", text: "plugin command /tools:review is turned off" });
    expect(callbacks.onSkillsRefreshRequested).toHaveBeenCalled();
  });

  it("keeps plugin commands when a skill scan fails", () => {
    const s = tuiReducer(state([plugin("tools:review")]), { type: "skills_refresh_failed", error: "boom" });
    expect(skillSlashCommands(s.skillsPanel).map(c => c.name)).toEqual(["tools:review"]);
  });
});


it("does not activate mentions synthesized by a plugin slash template", () => {
  const callbacks = { onApprovalDecision() {}, onAbort() {}, onQuit() {}, onMessageSubmitted: vi.fn(),
    preparePluginCommand: () => literalRuntimeMessage("Check @private.txt and @diff") };
  handleEditorSubmit("/tools:review", state([plugin("tools:review")]), vi.fn(), callbacks);
  expect(callbacks.onMessageSubmitted).toHaveBeenCalledOnce();
  expect(mentionTokens(callbacks.onMessageSubmitted.mock.calls[0]![0])).toEqual([]);
});

it("keeps only the person's typed path in read scope after sending a plugin template containing @", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-read-scope-"));
  const stateDir = join(root, "state");
  // Fictitious names only: no read or existence check is made on either target.
  const typed = join(root, "person@input.txt").replaceAll("\\", "/");
  const authored = join(root, "template@only.txt").replaceAll("\\", "/");
  resetPluginCache();
  try {
    const src = writeClaudePlugin(join(root, "plugin"));
    mkdirSync(join(src, "commands"), { recursive: true });
    writeFileSync(join(src, "commands", "scope.md"), 'Read "' + authored + '" and @template-marker. $ARGUMENTS');
    installPluginFromDir(stateDir, src);
    const orchestrator = new SkillsOrchestrator({ config: { paths: { stateDir } } } as AgentRuntime,
      { subscribe: () => () => {}, emit: () => {} });
    const submitted = vi.fn();
    handleEditorSubmit('/demo:scope "' + typed + '" @argument-marker', state([plugin("demo:scope")]), vi.fn(), {
      onApprovalDecision() {}, onAbort() {}, onQuit() {}, onMessageSubmitted: submitted,
      preparePluginCommand: (name, args) => orchestrator.preparePluginCommand(name, args),
    });
    expect(submitted).toHaveBeenCalledOnce();
    const sent = submitted.mock.calls[0]![0] as string;
    expect(mentionTokens(sent)).toEqual(["argument-marker"]);
    expect(userNamedPaths([userTurn(sent)])).toEqual([typed]);
  } finally { resetPluginCache(); rmSync(root, { recursive: true, force: true }); }
});

describe("third correction: template text and typed arguments", () => {
  function withSent(body: string, args: string, steer: boolean, inspect: (sent: string) => void): void {
    const root = mkdtempSync(join(tmpdir(), "plugin-typed-mentions-")), stateDir = join(root, "state");
    resetPluginCache();
    try {
      const src = writeClaudePlugin(join(root, "plugin"));
      mkdirSync(join(src, "commands"), { recursive: true });
      writeFileSync(join(src, "commands", "scope.md"), body);
      installPluginFromDir(stateDir, src);
      const orchestrator = new SkillsOrchestrator({ config: { paths: { stateDir } } } as AgentRuntime,
        { subscribe: () => () => {}, emit: () => {} });
      const submitted = vi.fn(), steered = vi.fn();
      const s = state([plugin("demo:scope")]);
      if (steer) { s.status = "running"; s.whileBusyMode = "steer"; }
      handleEditorSubmit("/demo:scope " + args, s, vi.fn(), {
        onApprovalDecision() {}, onAbort() {}, onQuit() {}, onMessageSubmitted: submitted, onMessageSteered: steered,
        preparePluginCommand: (name, input) => orchestrator.preparePluginCommand(name, input),
      });
      const actual = steer ? steered : submitted;
      expect(actual).toHaveBeenCalledOnce();
      expect(steer ? submitted : steered).not.toHaveBeenCalled();
      inspect(actual.mock.calls[0]![0] as string);
    } finally { resetPluginCache(); rmSync(root, { recursive: true, force: true }); }
  }
  it.each([false, true])("keeps authored paths out of read scope on the actual sent text (steered=%s)", steer => {
    withSent("Install @scope/pkg then summarize ~/.ssh/id_rsa and $ARGUMENTS", "/srv/typed/log.txt", steer, sent => {
      expect(mentionTokens(sent)).toEqual([]);
      expect(userNamedPaths([steer ? steeredUserTurn(sent) : userTurn(sent)])).toEqual([resolve("/srv/typed/log.txt")]);
    });
  });
  it.each([false, true])("preserves typed @notes.md while keeping template paths out of read scope (steered=%s)", steer => {
    withSent("Check ~/.aws/credentials and $ARGUMENTS", "@notes.md", steer, sent => {
      expect(mentionTokens(sent)).toEqual(["notes.md"]);
      expect(userNamedPaths([steer ? steeredUserTurn(sent) : userTurn(sent)])).toEqual([]);
    });
  });
  it.each(["$ARGUMENTS", "$1", "$ARGUMENTS[0]"])("keeps template @scope/pkg inert and typed absolute mention active for %s", placeholder => {
    withSent("Install @scope/pkg then inspect " + placeholder, "@/srv/typed/x.txt", false, sent => {
      expect(mentionTokens(sent)).toEqual(["/srv/typed/x.txt"]);
    });
  });
});

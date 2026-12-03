import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pluginSlashCommands, resolveSlashCommand } from "../commands/slash-commands.js";
import { dispatchSlashCommand } from "../commands/slash-command-handler.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { typedArgsOfRendered } from "../../session/rendered-command-texts.js";
vi.mock("../../sandbox/usage-operator-context.js", () => ({isVerifiedOperatorProcess: () => true}));
vi.mock("../../runtime/runtime-known-secrets.js", () => ({runtimeKnownSecrets: () => []}));
import type { AgentRuntime } from "../../runtime/bootstrap.js";
import { SkillsOrchestrator } from "./skills-orchestrator.js";
import type { PluginCommandRow } from "./skills-panel-state.js";

const own = (name: string, source: "project" | "profile", description = name): PluginCommandRow =>
  ({ name, command: name, description, source });
const plugin = (name: string): PluginCommandRow => ({ name, command: name.slice(name.indexOf(":") + 1), description: name });

describe("the operator's own commands in the slash palette (ATO-2229)", () => {
  it("lists them by name with their folder, and keeps the bare name from a plugin", () => {
    const commands = pluginSlashCommands([own("review", "project", "Review the diff"), plugin("tools:review")]);
    expect(commands).toEqual([
      { name: "review", description: "Review the diff (project)", pluginCommand: "review" },
      { name: "tools:review", description: "tools:review", pluginCommand: "tools:review" },
    ]);
    expect(dispatchSlashCommand("/review src/a.ts", commands).pluginCommandInvocation)
      .toEqual({ name: "review", args: "src/a.ts" });
  });

  it("prioritizes the profile even when the project row comes first", () => {
    const commands = pluginSlashCommands([own("team:review", "project"), own("team:review", "profile"), plugin("team:review")]);
    expect(commands).toHaveLength(1);
    expect(commands[0]?.description).toBe("team:review (profile)");
  });

  it("never shadows a built-in command", () => {
    const commands = pluginSlashCommands([own("help", "profile")]);
    expect(commands).toEqual([]);
    expect(resolveSlashCommand("help", commands)?.pluginCommand).toBeUndefined();
  });
});

describe("SkillsOrchestrator.preparePluginCommand for own commands", () => {
  let root: string;
  let stateDir: string;
  let workingDir: string;
  let orchestrator: SkillsOrchestrator;

  const put = (path: string, content: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  };

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "own-commands-")));
    stateDir = join(root, "state");
    workingDir = join(root, "work");
    mkdirSync(workingDir, { recursive: true });
    const runtime = {
      config: { paths: { stateDir, userConfigFile: join(stateDir, "config.json") }, skills: { projectTrust: [] } },
      capabilities: { workingDir },
    } as unknown as AgentRuntime;
    orchestrator = new SkillsOrchestrator(runtime, { subscribe: () => () => {}, emit: () => {} });
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("previews the complete individual snapshot and sends it unchanged after both files change", async () => {
    const session = createEmptySessionState({id:"test",workingDir});
    const events: string[] = [];
    const send = vi.fn();
    const scoped = new SkillsOrchestrator({
      config: {paths:{stateDir}}, capabilities:{workingDir}, turnController:{isBusy:()=>false}, sessionStore:{loadHeadlessResume:()=>session},
      reviewOwnCommandRoute:()=>({label:"local-fixture",recheck:()=>{}}),
    } as unknown as AgentRuntime, {subscribe:()=>()=>{},emit: value => events.push((value as {text:string}).text)}, { currentSession:()=>session });
    put(join(workingDir, ".claude","commands","review.md"), "Check $1 with @{rule.txt}");
    put(join(workingDir, "rule.txt"), "first file");
    await scoped.reviewOwnCommand("review sample", send);
    const preview = events.at(-1)!;
    expect(preview).toContain("first file");
    expect(preview).toContain("Check sample with @rule.txt");
    expect(send).not.toHaveBeenCalled();
    put(join(workingDir, "rule.txt"), "second file");
    put(join(workingDir, ".claude","commands","review.md"), "changed");
    const code = preview.split(" ").at(-1)!;
    await scoped.reviewOwnCommand("confirm " + code, send);
    const text = send.mock.calls[0]?.[0] as string;
    expect(text).toBe(preview.split("\n\n").slice(1,-1).join("\n\n"));
    expect(typedArgsOfRendered(text)).toBe("");
    await scoped.reviewOwnCommand("confirm " + code, send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("requires a fresh decision when the reviewed provider changes", async () => {
    const session = createEmptySessionState({id:"test",workingDir});
    const events: string[] = [];
    const send = vi.fn();
    let destination = "alpha";
    const scoped = new SkillsOrchestrator({
      config: {paths:{stateDir}}, capabilities:{workingDir}, turnController:{isBusy:()=>false},
      sessionStore:{loadHeadlessResume:()=>session},
      reviewOwnCommandRoute: () => {
        const captured = destination;
        return { label: captured, recheck() { if (captured !== destination) throw new Error("Model route changed. Preview the command again."); } };
      },
    } as unknown as AgentRuntime, {subscribe:()=>()=>{},emit:value=>events.push((value as {text:string}).text)}, {currentSession:()=>session});
    put(join(workingDir, ".claude","commands","review.md"), "fixture");
    await scoped.reviewOwnCommand("review",send);
    const code = events.at(-1)!.split(" ").at(-1)!;
    destination = "beta";
    await scoped.reviewOwnCommand("confirm " + code,send);
    expect(send).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatch(/route changed/i);
  });

  it("says once in the chat which command file it skipped and why", () => {
    const emitted: Array<{ type?: string; text?: string }> = [];
    const runtime = {
      config: { paths: { stateDir, userConfigFile: join(stateDir, "config.json") }, skills: { projectTrust: [] } },
      capabilities: { workingDir },
    } as unknown as AgentRuntime;
    const watched = new SkillsOrchestrator(runtime, {
      subscribe: () => () => {},
      emit: (action: unknown) => emitted.push(action as { type?: string; text?: string }),
    });
    put(join(stateDir, "commands", "help.md"), "My help\n");
    put(join(stateDir, "commands", "ship.md"), "Ship it\n");
    watched.refresh();
    watched.refresh();
    const lines = emitted.filter(a => a.type === "system_message").map(a => a.text);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("help.md skipped: same name as built-in /help, rename the file");
  });

  it("does not run a project command in a folder that is not trusted", () => {
    put(join(workingDir, ".atomic-agent", "commands", "deploy.md"), "Deploy\n");
    expect(() => orchestrator.preparePluginCommand("deploy", "")).toThrow();
  });
});

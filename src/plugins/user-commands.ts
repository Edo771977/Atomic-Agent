import { opendirSync, realpathSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { readAdmittedFile } from "../tools/read-scope/read-admitted-file.js";
import { frontMatterProblem } from "./command-front-matter.js";
import { parseCommandFile, renderCommandTemplate } from "./plugin-commands.js";
import { projectCommandKey } from "./project-command-trust.js";

export type UserCommandSource = "profile" | "project";
export interface UserCommand { name: string; description: string; argumentHint?: string; source: UserCommandSource; file: string; dir: string }
export interface UserCommandOptions { stateDir: string; workingDir: string; includeProject: boolean }
export interface UserCommandProblem { file: string; reason: string; skipped: boolean }
export const PROJECT_COMMAND_DIRS = [".atomic-agent/commands", ".claude/commands"] as const;
export const PROFILE_COMMAND_DIR = "commands";
export function userCommandDirs(options: UserCommandOptions): { dir: string; source: UserCommandSource }[] {
  return [
    { dir: resolve(options.stateDir, PROFILE_COMMAND_DIR), source: "profile" },
    ...(options.includeProject ? PROJECT_COMMAND_DIRS.map(d => ({ dir: resolve(options.workingDir, d), source: "project" as const })) : []),
  ];
}

/** Enumerate names only. A preview, never a palette refresh, reads the selected file. */
export function listUserCommands(options: UserCommandOptions) {
  const commands: UserCommand[] = [];
  const problems: UserCommandProblem[] = [];
  const seen = new Set<string>();
  let visited = 0;
  function walk(dir: string, root: string, source: UserCommandSource, prefix: string[]) {
    let actual: string;
    try { actual = realpathSync.native(dir); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
    if (relative(dir, actual) !== "") return;
    const directory = opendirSync(actual);
    try {
      for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
        if (++visited > 600) throw new Error("Too many entries in the command folders.");
        if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (prefix.length < 3 && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(entry.name)) walk(path, root, source, [...prefix, entry.name]);
          continue;
        }
        if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue;
        const part = basename(entry.name).slice(0, -3);
        if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(part)) {
          problems.push({ file: root, reason: "a filename is not a valid command name", skipped: true }); continue;
        }
        const name = [...prefix, part].join(":").toLowerCase();
        if (seen.has(name)) continue;
        seen.add(name);
        commands.push({ name, description: name, source, file: path, dir: root });
        if (commands.length > 200) throw new Error("Too many own commands.");
      }
    } finally { directory.closeSync(); }
  }
  for (const { dir, source } of userCommandDirs(options)) walk(dir, dir, source, []);
  commands.sort((a, b) => a.name.localeCompare(b.name));
  return { commands, problems, diagnostics: problems.map(problem => problem.reason) };
}

export async function renderUserCommand(command: UserCommand, args: string) {
  if (Buffer.byteLength(args) > 1024) throw new Error("Command arguments exceed 1024 bytes.");
  const bytes = await readAdmittedFile(command.file, 8192, undefined, true);
  const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const problem = frontMatterProblem(content);
  if (problem) throw new Error(problem);
  const parsed = parseCommandFile(content);
  const text = renderCommandTemplate(parsed.body, args, { root: command.dir, data: command.dir });
  return { text: text.replace(/@\{([^\s{}]+)\}/g, "@$1"), key: projectCommandKey(command.dir, command.file, content) };
}

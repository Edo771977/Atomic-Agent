import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "./command-segments.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { credentialScriptFlow } from "./credential-script-flow.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

const COMPUTED = "$__computed__";
const CLI = /^(?:atag|atomic-agent)(?:\.exe|\.cmd)?$/;

/** Credential-only inspection: preserves raw argv/quoted bodies, never reads files. */
export function credentialCommandSegments(input: GuardInput): string[][] {
  const result: string[][] = [];
  let remaining = 2048;
  const visit = (segments: readonly (readonly string[])[], depth: number, line?: string): void => {
    if (depth >= 8 || remaining <= 0) {
      if (line && /config\s+secrets/i.test(line)) result.push(["atag", "config", "secrets", COMPUTED]);
      return;
    }
    if (line !== undefined) {
      const flow = credentialScriptFlow(line);
      segments = splitCommandSegments(flow.line);
      for (const script of flow.scripts) visit(splitCommandSegments(script), depth + 1, script);
    }
    const expanded = segments.flatMap(words => shellWrapperSegments(words));
    for (const words of expanded) {
      if (--remaining < 0) return;
      result.push([...words]);
      const name = programName(words[0] ?? "");
      const args = words.slice(1);
      const bodies: string[] = [];
      if (name === "cmd") {
        const flag = args.findIndex(arg => /^\/[ck]$/i.test(arg));
        if (flag >= 0) bodies.push(args.slice(flag + 1).join(" "));
      }
      if (name === "env") {
        for (let i = 0; i < args.length; i++) {
          const split = /^-[A-Za-z0-9]*S(.*)$/.exec(args[i]!);
          if (split) { bodies.push(split[1] || args[i + 1] || ""); break; }
        }
      }
      if (["pwsh", "powershell"].includes(name)) {
        const flag = args.findIndex(arg => /^-(?:c|command)$/i.test(arg));
        if (flag >= 0) bodies.push(args.slice(flag + 1).join(" "));
      }
      if (NESTED_SHELL_PROGRAMS.includes(name)) bodies.push(...scanNestedShellOptions(args, name).scripts);
      if (name === "eval") bodies.push(args.join(" "));
      if (["script", "su", "flock"].includes(name)) {
        for (let i = 0; i < args.length; i++) {
          const arg = args[i]!;
          if (/^(?:-[A-Za-z]*c|--command)$/.test(arg) && args[i + 1] !== undefined) bodies.push(args[i + 1]!);
          else if (arg.startsWith("--command=")) bodies.push(arg.slice(10));
        }
      }
      if (name === "watch" || name === "tmux") {
        let i = name === "tmux" ? 1 : 0;
        if (name !== "tmux" || /^(?:new|new-session|neww|new-window|splitw|split-window)$/.test(args[0] ?? "")) {
          while (i < args.length && args[i]!.startsWith("-")) {
            const takesValue = name === "watch" ? /^(?:-n|--interval)$/ : /^-(?:s|n|t|c|x|y|F|e)$/;
            i += takesValue.test(args[i]!) ? 2 : 1;
          }
          if (args[i] !== undefined) bodies.push(args.slice(i).join(" "));
        }
      }
      const printsData = ["echo", "printf"].includes(programName(shellWrapperSegments(words).at(-1)?.[0] ?? ""));
      if ((name === "xargs" || name === "parallel") && !printsData) {
        const separator = args.findIndex(word => word === ":::" || word === "::::");
        const template = separator < 0 ? args : args.slice(0, separator);
        let placeholder: string | undefined;
        for (let i = 0; i < template.length; i++) {
          if (template[i] === "-I" || template[i] === "--replace") placeholder = template[i + 1];
          else if (template[i]!.startsWith("-I")) placeholder = template[i]!.slice(2);
          else if (template[i]!.startsWith("--replace=")) placeholder = template[i]!.slice(10);
        }
        const mapped = template.map(word => placeholder && word.includes(placeholder) || /\{[^}]*\}/.test(word) ? COMPUTED : word);
        // List executors append input to an incomplete CLI invocation. Unknown
        // slots must not turn that invocation into a grantable ordinary shell.
        const cli = mapped.findIndex(word => CLI.test(programName(word)));
        if (cli >= 0) {
          const tail = mapped.slice(cli + 1);
          if (tail.length === 0) result.push([name, "atag", "config", "secrets", COMPUTED]);
          else if (tail[0] === "config" && tail.length === 1) result.push([name, "atag", "config", "secrets", COMPUTED]);
          else result.push([name, ...mapped.slice(cli), ...(tail.length === 2 && tail[1] === "secrets" ? [COMPUTED] : [])]);
        }
        for (const word of mapped) if (/\s/.test(word)) bodies.push(word);
        if (separator >= 0 && cli < 0) bodies.push(...args.slice(separator + 1));
      }
      for (const body of bodies) visit(splitCommandSegments(body), depth + 1, body);
    }

    // Only literal producers in a line feeding a script-reading shell are
    // interpreted as code. Neither script files nor runtime stdin are read.
    const scriptReader = (words: readonly string[]) => {
      words = shellWrapperSegments(words).at(-1) ?? words;
      const name = programName(words[0] ?? "");
      return NESTED_SHELL_PROGRAMS.includes(name) && (scanNestedShellOptions(words.slice(1), name).readsStdin || words.some(word => ["/dev/stdin", "/dev/fd/0"].includes(word)));
    };
    if (line) {
      const tokens = lexShellLine(line, "posix");
      let stages: Array<{ words: string[]; scripts: string[] }> = [];
      let stage = { words: [] as string[], scripts: [] as string[] };
      const flush = () => {
        stages.push(stage);
        for (let i = 0; i < stages.length; i++) if (scriptReader(stages[i]!.words)) {
          for (const body of stages[i]!.scripts) visit(splitCommandSegments(body), depth + 1, body);
          for (const producer of stages.slice(0, i)) {
            const words = shellWrapperSegments(producer.words).at(-1) ?? producer.words;
            if (["echo", "printf"].includes(programName(words[0] ?? ""))) visit(splitCommandSegments(words.slice(1).join(" ")), depth + 1);
          }
        }
        stages = [];
        stage = { words: [], scripts: [] };
      };
      for (let i = 0; tokens && i < tokens.length; i++) {
        const token = tokens[i]!;
        if (token.kind === "word") stage.words.push(token.text);
        else if (token.kind === "redirect") {
          const value = tokens[++i];
          if (token.writes === "here-string" && value?.kind === "word") stage.scripts.push(value.text);
        } else if (token.kind === "separator" && token.pipe) {
          stages.push(stage); stage = { words: [], scripts: [] };
        } else flush();
      }
      flush();
    }
  };
  const line = input.shellLine ?? (/\s/.test(input.cmd) ? [input.cmd, ...input.rawArgs].join(" ") : undefined);
  visit(line === undefined ? [[input.cmd, ...input.rawArgs]] : splitCommandSegments(line), 0, line);
  return result;
}

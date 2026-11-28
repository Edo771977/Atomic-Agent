import { lexShellLine } from "./shell-line-lexer.js";
import { programName } from "./command-segments.js";

/** Credential-only env option boundaries; never changes saved-rule parsing. */
export function credentialEnvCommand(args: readonly string[], depth = 0): { command: readonly string[]; reset: boolean } {
  let reset = false;
  if (depth >= 8 || args.length > 2048) return { command: [], reset: true };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg)) { reset ||= /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(arg); continue; }
    if (arg === "--") return { command: args.slice(i + 1), reset };
    if (arg === "-") { reset = true; continue; }
    if (!arg.startsWith("-")) {
      if (programName(arg) === "env") {
        const nested = credentialEnvCommand(args.slice(i + 1), depth + 1);
        return { command: nested.command, reset: reset || nested.reset };
      }
      return { command: args.slice(i), reset };
    }
    if (arg.startsWith("--i") && "--ignore-environment".startsWith(arg)) { reset = true; continue; }
    let option = arg.split("=", 1)[0]!;
    let attached = arg.includes("=") ? arg.slice(option.length + 1) : undefined;
    if (!arg.startsWith("--")) for (let offset = 1; offset < arg.length; offset++) {
      const letter = arg[offset]!;
      if (letter === "i") reset = true;
      if (!"uCSa".includes(letter)) continue;
      option = "-" + letter; attached = arg.slice(offset + 1) || undefined; break;
    }
    if (!["-u", "--unset", "-C", "--chdir", "-a", "--argv0", "-S", "--split-string"].includes(option)) continue;
    const value = attached ?? args[++i];
    if (["-u", "--unset"].includes(option) && /^ATOMIC_AGENT_TOOL_CHILD$/i.test(value ?? "")) reset = true;
    if (["-S", "--split-string"].includes(option) && value !== undefined) {
      const words = lexShellLine(value, "posix");
      if (!words?.every(word => word.kind === "word")) return { command: [], reset };
      const nested = credentialEnvCommand([...words.map(word => word.text), ...args.slice(i + 1)], depth + 1);
      return { command: nested.command, reset: reset || nested.reset };
    }
  }
  return { command: [], reset };
}

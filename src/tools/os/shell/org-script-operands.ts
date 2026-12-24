import { programName, NESTED_SHELL_PROGRAMS, scanNestedShellOptions } from "../shell-command-guard/command-segments.js";
import { posix } from "node:path";

export type ScriptOperand = { kind: "inline" | "file" | "stdin" | "none" | "unknown"; operand?: string; stdin?: true };
type ScriptAnalysis = "organization" | "personal";

// Personal stdin detection retains its established option boundary. New
// organization selectors must not silently change unrelated saved-rule matches.
const PERSONAL_NODE_VALUES = ["-r", "--require", "--import", "--input-type", "--loader", "--experimental-loader", "--conditions", "--inspect-port", "--title", "--icu-data-dir", "--openssl-config", "--redirect-warnings", "--report-directory", "--report-filename", "--diagnostic-dir", "--unhandled-rejections", "--test-name-pattern", "--test-skip-pattern", "--test-concurrency", "--test-reporter", "--test-reporter-destination", "--test-shard", "--test-timeout", "--max-old-space-size", "--stack-trace-limit", "--stack-size", "--stack_size", "--env-file", "--env-file-if-exists", "--watch-path", "--disable-warning", "--dns-result-order", "--localstorage-file"];
const ORGANIZATION_NODE_MODULES = ["--test-reporter", "--test-global-setup", "--bench-reporter"];
const ORGANIZATION_NODE_VALUES = [...PERSONAL_NODE_VALUES, "--tls-cipher-list", "--tls-keylog", "-C", "--max-semi-space-size", "--max-http-header-size", "--secure-heap", "--experimental-default-type", "--snapshot-blob", "--cpu-prof-dir", "--heap-prof-dir", "--cpu-prof-name", "--heap-prof-name", "--heapsnapshot-signal", "--report-signal", "--report-dir", "--trace-event-categories", "--trace-event-file-pattern", "--watch-kill-signal", "--test-isolation",
  ...ORGANIZATION_NODE_MODULES,
  "--bench-isolation", "--bench-name-pattern", "--bench-reporter-destination",
  "--bench-samples", "--bench-warmup", "--cpu-prof-interval",
  "--debug-port", "--disable-proto", "--experimental-package-map",
  "--experimental-test-isolation", "--experimental-test-tag-filter", "--heap-prof-interval",
  "--heapsnapshot-near-heap-limit", "--inspect-publish-uid", "--max-old-space-size-percentage",
  "--network-family-autoselection-attempt-timeout", "--process-timeout", "--secure-heap-min",
  "--test-coverage-branches", "--test-coverage-exclude", "--test-coverage-functions",
  "--test-coverage-include", "--test-coverage-lines", "--test-random-seed",
  "--test-rerun-failures", "--trace-require-module", "--use-largepages",
  "--v8-pool-size", "--allow-fs-read", "--allow-fs-write",
];
const PERSONAL_NODE_OPERATIONAL = /^(?:-c|--check|--test|--watch|--trace-warnings|--trace-deprecation|--no-warnings|--enable-source-maps|--use-strict|--pending-deprecation|--expose-gc|--no-deprecation|--trace-uncaught|--abort-on-uncaught-exception|--(?:no-)?experimental-strip-types|--experimental-vm-modules|--preserve-symlinks(?:-main)?|--test-only|--(?:experimental-)?permission|--(?:no-)?experimental-require-module|--no-addons|--inspect(?:-brk)?(?:=.*)?)$/;
// Arity knowledge, not an allowlist: other long flags remain readable without
// stdin, but their following word cannot prove a file when stdin is supplied.
const NODE_BOOLEAN_OPTIONS = new Set(["--cpu-prof", "--heap-prof", "--experimental-test-coverage", "--throw-deprecation", "--trace-exit", "--trace-sigint", "--experimental-detect-module", "--harmony", "--frozen-intrinsics", "--no-experimental-fetch", "--zero-fill-buffers", "--watch-preserve-output", "--openssl-legacy-provider", "--experimental-sqlite", "--trace-gc", "--use-system-ca", "--jitless", "--prof", "--experimental-transform-types", "--test-force-exit", "--tls-min-v1.0", "--tls-min-v1.1", "--tls-min-v1.2", "--tls-min-v1.3", "--tls-max-v1.2", "--tls-max-v1.3"]);
function nodeBooleanOption(option: string): boolean {
  const known = (name: string) => PERSONAL_NODE_OPERATIONAL.test(name) || NODE_BOOLEAN_OPTIONS.has(name);
  return known(option) || option.startsWith("--no-") && known(`--${option.slice(5)}`);
}

/** Linear selector scan; does not interpret replacement text or compile a regex. */
function sedExternalCommand(script: string): boolean {
  let i = 0;
  const delimited = (delimiter: string) => {
    while (i < script.length) {
      const char = script[i++];
      if (char === "\\") i++;
      else if (char === delimiter) return;
    }
  };
  while (i < script.length) {
    while (i < script.length && /[\s\d$,!;{}]/.test(script[i]!)) i++;
    if (script[i] === "/") { i++; delimited("/"); continue; }
    const command = script[i++];
    if (command === "e") return true;
    if (command === "s" && i < script.length) {
      const delimiter = script[i++]!;
      delimited(delimiter); delimited(delimiter);
      while (i < script.length && !/[;{}\n\s]/.test(script[i]!)) {
        const flag = script[i++];
        if (flag === "e") return true;
        if (flag === "w") break;
      }
    }
    while (i < script.length && !/[;{}\n]/.test(script[i]!)) { if (script[i] === "\\") i++; i++; }
    i++;
  }
  return false;
}

/** Distinguish logical OR/regex/string pipes from awk's external pipes. */
function awkExternalCommand(script: string): boolean {
  let i = 0, operand = true;
  const quoted = (delimiter: string): boolean => {
    while (i < script.length) {
      const char = script[i++];
      if (char === "\\") i++;
      else if (char === delimiter) return true;
    }
    return false;
  };
  while (i < script.length) {
    const char = script[i++]!;
    if (/\s/.test(char)) continue;
    if (char === "#") { while (i < script.length && script[i] !== "\n") i++; continue; }
    if (char === '"' || char === "/" && operand) {
      if (!quoted(char)) return true;
      operand = false; continue;
    }
    if (char === "|") { if (script[i] !== "|") return true; i++; operand = true; continue; }
    if (char === "@") return true;
    if (/[A-Za-z_]/.test(char)) {
      const start = i - 1;
      while (i < script.length && /[A-Za-z_0-9]/.test(script[i]!)) i++;
      const word = script.slice(start, i);
      if (word === "system" && /^\s*\(/.test(script.slice(i))) return true;
      operand = /^(?:print|printf|return|getline)$/.test(word); continue;
    }
    if (/[0-9.]/.test(char)) { operand = false; continue; }
    operand = !/[)\]]/.test(char);
  }
  return false;
}

/** Lexical cwd only; Windows absolute spellings must not become relative POSIX suffixes. */
export function resolveScriptCwd(cwd: string | undefined, workingDir = process.cwd()): string {
  const normalize = (value: string) => value.replace(/\\/g, "/").replace(/^([A-Za-z]:\/)/, "/$1");
  return posix.resolve(normalize(workingDir), normalize(cwd ?? "."));
}

/** Descriptor identities cannot be inferred from a different stdin payload. */
export function scriptStream(operand: string | undefined, cwd = process.cwd()): "stdin" | "unknown" | "none" | null {
  if (operand === undefined) return null;
  if (operand.includes("\0")) return "unknown";
  if (operand === "-") return "stdin";
  const path = posix.resolve(resolveScriptCwd(undefined, cwd), operand);
  if (path === "/dev/null") return "none";
  if (path === "/dev/stdin" || path === "/dev/fd/0" || /^\/proc\/(?:self|thread-self|\d+)\/(?:task\/(?:self|thread-self|\d+)\/)?fd\/0$/.test(path)) return "stdin";
  return /^\/(?:dev|proc)(?:\/|$)/.test(path) ? "unknown" : null;
}

export function scriptInput(words: readonly string[], cwd = process.cwd(), analysis: ScriptAnalysis = "organization"): "stdin" | "unknown" | null {
  const name = programName(words[0] ?? ""), args = words.slice(1);
  if (NESTED_SHELL_PROGRAMS.includes(name)) {
    const options = scanNestedShellOptions(args, name);
    if (options.readsStdin) return "stdin";
    if (options.runsCommand) return null;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!;
      if (arg === "--") { const stream = scriptStream(args[i + 1], cwd); return stream === "none" ? null : stream; }
      if (/^(?:--rcfile|--init-file|[-+][A-Za-z]*[oO])$/.test(arg)) { i++; continue; }
      if (arg.startsWith("-") || arg.startsWith("+")) continue;
      const stream = scriptStream(arg, cwd); return stream === "none" ? null : stream;
    }
    return null;
  }
  const script = interpreterScript(words, cwd, analysis);
  const stream = script?.stdin === true || script?.kind === "stdin" ? "stdin" : script?.kind === "file" ? scriptStream(script.operand, cwd) : null;
  // Keep the existing conservative interpreter/DSL decisions; only shell and
  // Make empty-script handling is relaxed here.
  return stream === "none" ? "unknown" : stream;
}

/** Static option boundaries only: never inspect or execute a program's code. */
export function interpreterScript(words: readonly string[], cwd = process.cwd(), analysis: ScriptAnalysis = "organization", hasStdin = false): ScriptOperand | null {
  const name = programName(words[0] ?? "");
  const args = words.slice(1);
  if (/^(?:source|\.)$/.test(name)) return { kind: args[0] ? "file" : "unknown", operand: args[0] };
  const python = /^python\d*(?:\.\d+)?$/.test(name);
  if (!python && !/^(?:node|perl|ruby|php|osascript|g?awk|sed)$/.test(name)) return null;
  if (/^(?:g?awk|sed)$/.test(name)) {
    const scripts: string[] = [];
    let file: string | undefined;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!;
      if (arg === "--") { if (scripts.length === 0 && file === undefined) scripts.push(args[++i] ?? ""); break; }
      if (/^(?:-f|--file)$/.test(arg)) { file = args[++i]; continue; }
      if (/^(?:-f.|--file=)/.test(arg)) { file = arg.replace(/^(?:-f|--file=)/, ""); continue; }
      if (/^(?:-e|--expression|--source)$/.test(arg)) { scripts.push(args[++i] ?? ""); continue; }
      if (/^(?:-e.|--expression=|--source=)/.test(arg)) { scripts.push(arg.replace(/^(?:-e|--expression=|--source=)/, "")); continue; }
      if (/^(?:-v|--assign|-F|--field-separator)$/.test(arg) && name !== "sed") { i++; continue; }
      if (arg.startsWith("-")) continue;
      if (scripts.length === 0 && file === undefined) scripts.push(arg);
      continue;
    }
    // External-command extensions are not the ordinary text-processing DSL.
    const opaque = scripts.some(script => name === "sed" ? sedExternalCommand(script) : awkExternalCommand(script));
    return opaque ? { kind: "inline" } : file !== undefined ? { kind: "file", operand: file } : { kind: "none" };
  }
  let nodeInputType = false;
  let nodeCodeLoad = false;
  let nodeInteractive = false;
  const selected = (operand: string | undefined): ScriptOperand => {
    const stdin = operand === undefined || scriptStream(operand, cwd) === "stdin";
    if (name === "node" && (nodeCodeLoad || (nodeInputType || nodeInteractive) && stdin)) return { kind: "inline", ...(stdin ? { stdin: true } : {}) };
    return operand === undefined ? { kind: "stdin" } : { kind: operand === "-" ? "stdin" : "file", operand };
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") return selected(args[i + 1]);
    if (arg === "-" || !arg.startsWith("-")) return selected(arg);
    if (python) {
      if (/^-c/.test(arg)) return { kind: "inline" };
      if (/^-m/.test(arg)) return { kind: "file", operand: arg.length > 2 ? arg.slice(2) : args[i + 1] };
      if (["-W", "-X", "--check-hash-based-pycs"].includes(arg)) { i++; continue; }
      if (/^-(?:W|X).|^--check-hash-based-pycs=/.test(arg)) continue;
      if (/^--(?:help(?:-env|-xoptions|-all)?|version)$|^-[hV]$/.test(arg)) return { kind: "none" };
      if (!/^-[bBdEhiIOPqRsSuvVx]+$/.test(arg)) return { kind: "unknown" };
    } else if (name === "node") {
      const shortValue = (analysis === "personal" ? /^-r./ : /^-[rC]./).test(arg);
      const rawOption = shortValue ? arg.slice(0, 2) : arg.split("=", 1)[0]!;
      const option = analysis === "organization" && rawOption.startsWith("--") ? rawOption.replaceAll("_", "-") : rawOption;
      if (/^-(?:e|p)(?:.|$)/.test(arg) || option === "--eval" || option === "--print") return { kind: "inline" };
      const value = shortValue ? arg.slice(2) : arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[i + 1];
      const values = analysis === "personal" ? PERSONAL_NODE_VALUES : ORGANIZATION_NODE_VALUES;
      if ((["-r", "--require", "--import", "--loader", "--experimental-loader"].includes(option) || analysis === "organization" && ORGANIZATION_NODE_MODULES.includes(option)) && /^data:/i.test(value?.trimStart() ?? "")) nodeCodeLoad = true;
      const filesystem = option.startsWith("--allow-fs-");
      if (analysis === "organization" && filesystem && !values.includes(option)) {
        if (option === "--allow-fs-vfs") continue;
        return { kind: "unknown" };
      }
      if (values.includes(option) || (analysis === "personal" && filesystem)) {
        if (value === undefined) return { kind: "unknown" };
        nodeInputType ||= option === "--input-type";
        if (!arg.includes("=") && !shortValue) i++;
        continue;
      }
      if (analysis === "organization" && option === "--run") return { kind: "none" };
      nodeInteractive ||= arg === "-i" || option === "--interactive";
      if (/^(?:-v|--version|--help)$/.test(option) && !arg.includes("=")) return { kind: "none" };
      if (analysis === "organization" && hasStdin && option.startsWith("--") && !arg.includes("=") && value !== undefined && !value.startsWith("-") && !nodeBooleanOption(option)) return { kind: "unknown" };
      // Operational long flags are open-ended. Code-bearing selectors above
      // remain restrictive; unknown short forms still have uncertain boundaries.
      if (analysis === "personal" ? !PERSONAL_NODE_OPERATIONAL.test(arg) : !arg.startsWith("--") && !/^(?:-c|-i)$/.test(arg)) return { kind: "unknown" };
    } else if (name === "perl" || name === "ruby") {
      if (arg.startsWith("--")) {
        if (name === "ruby" && ["--encoding", "--external-encoding", "--internal-encoding"].includes(arg.split("=", 1)[0]!)) { if (!arg.includes("=")) i++; continue; }
        if (/^--(?:version|help)$/.test(arg)) return { kind: "none" };
        return { kind: "unknown" };
      }
      const valueFlags = name === "perl" ? "IMmFi" : "IrCFEKTW";
      for (let j = 1; j < arg.length && arg[1] !== "-"; j++) {
        const flag = arg[j]!;
        if (flag === "e" || name === "perl" && flag === "E") return { kind: "inline" };
        if (valueFlags.includes(flag)) { if (j === arg.length - 1) i++; break; }
      }
    } else if (name === "php") {
      if (/^-[rBRE]/.test(arg)) return { kind: "inline" };
      if (arg === "-f") return { kind: "file", operand: args[i + 1] };
      if (/^(?:-d|-c)$/.test(arg)) i++;
    } else if (name === "osascript") {
      if (arg === "-e") return { kind: "inline" };
      if (arg === "-l" || arg === "-s") i++;
    }
  }
  return selected(undefined);
}

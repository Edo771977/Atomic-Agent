import { programName } from "./command-segments.js";

const VALUES: Readonly<Record<string, readonly string[]>> = {
  pkexec: ["--user", "-u"],
  run0: ["--user", "--group", "--chdir", "--unit", "--description", "--slice", "--property", "--setenv", "--machine", "-u", "-g", "-D", "-p", "-E", "-M"],
  runuser: ["--user", "--group", "--supp-group", "--shell", "--whitelist-environment", "--command", "--session-command", "-c", "-u", "-g", "-G", "-s", "-w"],
  "systemd-run": ["--unit", "--property", "--description", "--slice", "--service-type", "--uid", "--gid", "--nice", "--working-directory", "--setenv", "--machine", "--host", "--expand-environment", "--on-active", "--on-calendar", "--on-boot", "--on-startup", "--on-unit-active", "--on-unit-inactive", "--timer-property", "-u", "-p", "-E", "-M", "-H"],
  machinectl: ["--uid", "--setenv", "--machine", "--host", "-E", "-M", "-H"],
};
const FLAGS: Readonly<Record<string, readonly string[]>> = {
  pkexec: ["--disable-internal-agent", "--help", "--version"],
  run0: ["--quiet", "--no-ask-password", "--background", "--pty", "--pipe", "--wait", "--collect", "--help", "--version", "-q"],
  runuser: ["--login", "--preserve-environment", "--fast", "--pty", "--no-pty", "--help", "--version", "-l", "-m", "-p", "-f", "-P", "-T", "-h", "-V"],
  "systemd-run": ["--scope", "--user", "--system", "--pipe", "--pty", "--wait", "--collect", "--quiet", "--no-ask-password", "--no-block", "--same-dir", "--remain-after-exit", "--send-sighup", "--help", "--version", "-q", "-P", "-t", "-G", "-d", "-r"],
  machinectl: ["--quiet", "--no-pager", "--no-legend", "--no-ask-password", "--all", "--full", "--read-only", "--help", "--version", "-q", "-a", "-l"],
};
const OPAQUE = ["atag", "$__computed_wrapper__"];

export const CREDENTIAL_IDENTITY_PROGRAMS = ["sudo", "doas", "pkexec", "run0", "runuser", "systemd-run", "machinectl"] as const;

export function credentialIdentityResets(words: readonly string[]): boolean {
  const name = programName(words[0] ?? "");
  if (!(CREDENTIAL_IDENTITY_PROGRAMS as readonly string[]).includes(name)) return false;
  if (name !== "systemd-run") return true;
  const target = credentialIdentityCommand(words) ?? words;
  return !words.slice(1, words.length - target.length).includes("--scope");
}

interface Option { next: number; key?: string; value?: string; flags: string[] }
function option(words: readonly string[], i: number, name: string): Option | null {
  const word = words[i]!, values = VALUES[name]!, flags = FLAGS[name]!;
  if (word.startsWith("--")) {
    const equal = word.indexOf("="), key = equal < 0 ? word : word.slice(0, equal);
    if (values.includes(key)) {
      const value = equal < 0 ? words[i + 1] : word.slice(equal + 1);
      return value === undefined ? null : { key, value, next: i + (equal < 0 ? 2 : 1), flags: [] };
    }
    return equal < 0 && flags.includes(key) ? { next: i + 1, flags: [key] } : null;
  }
  const seen: string[] = [];
  for (let j = 1; j < word.length; j++) {
    const key = `-${word[j]}`;
    if (values.includes(key)) {
      const attached = word.slice(j + 1), value = attached || words[i + 1];
      return value === undefined ? null : { key, value, next: i + (attached ? 1 : 2), flags: seen };
    }
    if (!flags.includes(key)) return null;
    seen.push(key);
  }
  return seen.length ? { next: i + 1, flags: seen } : null;
}

/** Credential-rule-only wrapper boundary; leaves personal rule parsing alone. */
function parseIdentity(words: readonly string[]): { command: readonly string[]; fresh: boolean } | null {
  const name = programName(words[0] ?? ""), values = VALUES[name];
  if (values === undefined) return null;
  let login = false, userOption = false, positionalUser = false, shell = "sh", scope = false;
  let script: string | undefined;
  let machineShell = false, host = false;
  const result = (command: readonly string[]) => ({ command, fresh: name === "runuser" ? login : name === "systemd-run" ? !scope : name === "machinectl" && machineShell });
  for (let i = 1; i < words.length;) {
    const word = words[i]!;
    if (name === "runuser" && word === "-") { login = true; i++; continue; }
    if (word === "--") {
      let target = words.slice(i + 1);
      if (name === "machinectl" && machineShell && !host) target = target.slice(1);
      if (name === "runuser" && !userOption && !positionalUser) target = target.slice(1);
      return result(script !== undefined ? [shell, "-c", script, ...target] : name === "runuser" && !userOption && target[0] === "-c" ? [shell, ...target] : target);
    }
    if (word.startsWith("-")) {
      const parsed = option(words, i, name);
      if (!parsed) return result(OPAQUE);
      if (parsed.flags.some(flag => ["--login", "-l"].includes(flag))) login = true;
      if (parsed.flags.includes("--scope")) scope = true;
      if (name === "runuser") {
        if (["--user", "-u"].includes(parsed.key ?? "")) userOption = true;
        if (["--shell", "-s"].includes(parsed.key ?? "")) shell = parsed.value!;
        if (["--command", "--session-command", "-c"].includes(parsed.key ?? "")) script = parsed.value!;
      }
      i = parsed.next; continue;
    }
    if (name === "machinectl") {
      if (!machineShell) { if (word !== "shell") return result([]); machineShell = true; i++; continue; }
      if (!host) { host = true; i++; continue; }
    }
    if (name === "runuser" && !userOption && !positionalUser) { positionalUser = true; i++; continue; }
    return result(script !== undefined ? [shell, "-c", script, ...words.slice(i)] : words.slice(i));
  }
  return result(script !== undefined ? [shell, "-c", script] : []);
}

export function credentialIdentityCommand(words: readonly string[]): readonly string[] | null {
  return parseIdentity(words)?.command ?? null;
}

export function credentialIdentityFreshEnvironment(words: readonly string[]): boolean {
  return parseIdentity(words)?.fresh ?? false;
}

import { programName } from "./command-segments.js";

const VALUES: Readonly<Record<string, readonly string[]>> = {
  pkexec: ["--user", "-u"],
  run0: ["--user", "--group", "--chdir", "--unit", "--description", "--slice", "--property", "--setenv", "--machine", "-u", "-g", "-D", "-p", "-E", "-M"],
  runuser: ["--user", "--group", "--supp-group", "--shell", "--whitelist-environment", "--login", "-l", "-u", "-g", "-G", "-s", "-w"],
  "systemd-run": ["--unit", "--property", "--description", "--slice", "--service-type", "--uid", "--gid", "--nice", "--working-directory", "--setenv", "--machine", "--host", "--expand-environment", "-u", "-p", "-E", "-M", "-H"],
  machinectl: ["--uid", "--setenv", "--machine", "--host", "-E", "-M", "-H"],
};

export const CREDENTIAL_IDENTITY_PROGRAMS = ["sudo", "doas", "pkexec", "run0", "runuser", "systemd-run", "machinectl"] as const;

export function credentialIdentityResets(words: readonly string[]): boolean {
  const name = programName(words[0] ?? "");
  if (!(CREDENTIAL_IDENTITY_PROGRAMS as readonly string[]).includes(name)) return false;
  if (name !== "systemd-run") return true;
  const target = credentialIdentityCommand(words) ?? words;
  return !words.slice(1, words.length - target.length).includes("--scope");
}

/** Credential-rule-only wrapper boundary; leaves personal rule parsing alone. */
export function credentialIdentityCommand(words: readonly string[]): readonly string[] | null {
  const name = programName(words[0] ?? ""), values = VALUES[name];
  if (values === undefined) return null;
  for (let i = 1; i < words.length; i++) {
    const word = words[i]!;
    if (name === "runuser") {
      if (word === "-c" || word === "--command") return ["sh", "-c", words[i + 1] ?? ""];
      if (word.startsWith("--command=")) return ["sh", "-c", word.slice(10)];
      if (word === "-") { i++; continue; }
    }
    if (name === "machinectl" && word === "shell") return words.slice(i + 2);
    if (word === "--") return words.slice(i + 1);
    if (!word.startsWith("-")) return words.slice(i);
    if (values.includes(word)) i++;
  }
  return [];
}

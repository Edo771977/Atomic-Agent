import { programName } from "./command-segments.js";

const VALUES: Readonly<Record<string, readonly string[]>> = {
  pkexec: ["--user", "-u"],
  run0: ["--user", "--group", "--chdir", "--unit", "--description", "--slice", "--property", "--setenv", "--machine", "-u", "-g", "-D", "-p", "-E", "-M"],
  runuser: ["--user", "--group", "--supp-group", "--shell", "--whitelist-environment", "-u", "-g", "-G", "-s", "-w"],
};

export const CREDENTIAL_IDENTITY_PROGRAMS = ["sudo", "doas", "pkexec", "run0", "runuser"] as const;

/** Credential-rule-only wrapper boundary; leaves personal rule parsing alone. */
export function credentialIdentityCommand(words: readonly string[]): readonly string[] | null {
  const values = VALUES[programName(words[0] ?? "")];
  if (values === undefined) return null;
  for (let i = 1; i < words.length; i++) {
    const word = words[i]!;
    if (word === "--") return words.slice(i + 1);
    if (!word.startsWith("-")) return words.slice(i);
    if (values.includes(word)) i++;
  }
  return [];
}

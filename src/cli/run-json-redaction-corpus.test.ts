import { expect, it } from "vitest";
import { maskSecrets } from "../error-reporting/secret-detector.js";
import { redactRunJsonEvent } from "./run-json-redaction.js";

// Reconstructed locally: the review's Linux scratchpad is unavailable on Windows.
// Baseline location rule captured from main a84c93fad, not a reimplementation of this PR.
const MAIN_PATH = /[A-Za-z]:[\\/][^\r\n"'<>]*|\\\\[^\s"'<>]+|(?<![\w:/])\/(?:[^\s"'<>]+)(?:\s+[^\s"'<>]+)?/g;
interface Probe { input: string; expected: string; privateParts: string[] }
const paths = [
  [String.raw`C:\Program Files (x86)\Steam\config\loginusers.vdf`, "loginusers.vdf"],
  [String.raw`C:\Users\John Smith`, "Smith"],
  ["/home/John Smith", "Smith"],
  ["/Users/Jane Doe", "Doe"],
  ["/home/alice/My Documents", "Documents"],
  [String.raw`C:\Users\John Smith\Documents\secret.txt`, "secret.txt"],
] as const;
const contexts: Array<(path: string) => string> = [
  p => p,
  p => `Installed to ${p}`,
  p => `Open ${p} and continue.`,
  p => `Saved to ${p} https://example.com/report`,
  p => `Use ${p} then continue.`,
  p => `Read ${p} for details.`,
  p => `Look in ${p} with care.`,
  p => `Path: ${p}  Next step.`,
  p => '`' + p + '` and continue.',
  p => `"${p}" and continue.`,
  p => `${p}, then continue.`,
  p => `${p}
Next line.`,
];
const probes: Probe[] = paths.flatMap(([path, tail]) => contexts.map(context => ({
  input: context(path), expected: context("[redacted:path]"), privateParts: [tail],
})));
probes.push(
  { input: "See https://example.com/docs for details. Then open /etc/hosts and continue…", expected: "See https://example.com/docs for details. Then open [redacted:path] and continue…", privateParts: ["/etc/hosts"] },
  { input: "C:/x and everything after", expected: "[redacted:path] and everything after", privateParts: ["C:/x"] },
  { input: String.raw`Use \\server\share\秘密.txt and continue.`, expected: "Use [redacted:path] and continue.", privateParts: ["秘密.txt"] },
  { input: "See https://example.com/docs for details.", expected: "See https://example.com/docs for details.", privateParts: [] },
  { input: "https://example.com/?redirect=/home/alice/secret", expected: "https://example.com/?redirect=[redacted:path]", privateParts: ["/home/alice/secret"] },
  { input: "file:///home/John Smith/private/key and more", expected: "[redacted:path] and more", privateParts: ["Smith", "private/key"] },
  { input: "Open /tmp/out.txt Next action", expected: "Open [redacted:path] Next action", privateParts: ["/tmp/out.txt"] },
  { input: "/var/log/app.log  Next step", expected: "[redacted:path]  Next step", privateParts: ["/var/log/app.log"] },
  { input: "/home/alice/out.txt Then continue", expected: "[redacted:path] Then continue", privateParts: ["/home/alice/out.txt"] },
  { input: "Read relative/path/file.txt and continue.", expected: "Read relative/path/file.txt and continue.", privateParts: [] },
  { input: "'/home/alice/My Documents/secret.txt' and continue", expected: "'[redacted:path]' and continue", privateParts: ["secret.txt"] },
);
it("reconstructs 83 privacy/prose probes with no leak beyond main", () => {
  expect(probes).toHaveLength(83);
  for (const probe of probes) {
    const baseline = maskSecrets(probe.input, []).replace(MAIN_PATH, "[redacted:path]");
    const actual = redactRunJsonEvent({ type: "message", text: probe.input }, []).text;
    expect(actual, probe.input).toBe(probe.expected);
    for (const part of probe.privateParts) {
      if (!baseline.includes(part)) expect(actual, probe.input).not.toContain(part);
    }
  }
});

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkShellCommandGuard } from "./index.js";

it("documents family-level textual limits and the planned runtime barrier", () => {
  const text = readFileSync(new URL("./README.md", import.meta.url), "utf8");
  for (const term of ["## Limiti noti del riconoscimento testuale", "difesa in profondità", "W5.3", "lettori di file", "copie e spostamenti", "percorsi calcolati", "funzioni e chiamate indirette", "testo frammentato", "script su disco", "quoting"]) expect(text).toContain(term);
});

it("states when for/select lists and printf assign protected command text", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const term of ["for/select list", "printf -v", "command body"]) expect(text).toContain(term);
  expect(text).not.toContain("An implicit for-loop value alone is not a local assignment for this rule");
});

it("documents literal IFS append and named printf assignments", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const term of ["IFS+=", "printf -v IFS"]) expect(text).toContain(term);
});

it("states the local mapfile and indirect-parameter coverage", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const term of ["mapfile/readarray", "one local level of indirection"]) expect(text).toContain(term);
});

it("documents static echo options, octal and ANSI-C normalization", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const term of ["zero-prefixed octal", "ANSI-C", "echo options"]) expect(text).toContain(term);
});

it("makes conservative disconnected-consumer false positives reviewable", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const term of ["disconnected-consumer false positives", "git commit -m", "rg 'atag", "independent command"]) expect(text).toContain(term);
});

it("bounds parameter consumers to local bindings and bare script to its input pipeline", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const term of ["positional parameters", "assigned on the same line", "literal IFS assignment", "connected upstream producer", "inherited editor/pager"]) expect(text).toContain(term);
});

it("states literal co-presence, flow-free decisions and explicit consent metadata", () => {
  const text = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const example of ["literal credential text", "code consumer", "no script-flow", "requireExplicitDecision", "file or network"]) expect(text).toContain(example);
});

it("documents the same literal rule in the README and the review", () => {
  for (const path of ["../../../cli/README.md", "../../../../docs/reviews/w51a-review-corrections.md"]) {
    const text = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const coverage of ["literal credential text", "code consumer", "requireExplicitDecision"]) expect(text).toContain(coverage);
  }
});

it("bounds text provenance claims for heredoc, process substitution and remote terminals", () => {
  for (const path of ["../../../cli/README.md", "../../../../docs/reviews/w51a-review-corrections.md"]) {
    const text = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const limit of ["SSH remote commands", "tmux send-keys", "arbitrary descriptor routing", "runtime transformations"]) expect(text).toContain(limit);
    expect(text).not.toContain("command substitutions still execute and are held");
  }
});

it("states the inline-language and file-indirection limits next to credential coverage", () => {
  const readme = readFileSync(new URL("../../../cli/README.md", import.meta.url), "utf8");
  for (const name of ["Python", "Node", "Perl", "awk", "Git aliases", "make", "npm run"]) expect(readme).toContain(name);
  expect(readme).toContain("not interpreted by the credential classifier");
  expect(readme).toContain("literal script input");
});

it.each([
  ["python3", ["-c", "import os; os.system('atag config secrets env')"]],
  ["node", ["-e", "require('child_process').execSync('atag config secrets env')"]],
  ["perl", ["-e", "system('atag config secrets env')"]],
  ["awk", ["BEGIN{system(\"atag config secrets env\")}"]],
  ["git", ["-c", "alias.fixture=!atag config secrets env", "fixture"]],
] as const)("does not mistake opaque %s language parsing for credential coverage", (cmd, rawArgs) => {
  const verdict = checkShellCommandGuard({ cmd, rawArgs, cwd: process.cwd() });
  if (cmd === "git") expect(verdict.action).toBe("approval_required");
  else expect(verdict.rule).not.toMatch(/^dangerous\.secrets_/);
});

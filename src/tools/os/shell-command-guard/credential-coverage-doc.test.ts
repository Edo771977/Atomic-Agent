import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkShellCommandGuard } from "./index.js";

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

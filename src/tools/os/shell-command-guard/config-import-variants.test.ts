import { expect, it } from "vitest";
import { checkShellCommandGuard } from "./index.js";
import { guardVerifyCommand, guardVerifyRun } from "../../verify/verify-run-guard.js";
import { parseVerifyRunArgs } from "../../verify/verify-run-args.js";

const lines = [
  "npx -y atomic-agent@0.8.0 import codex", "pnpm dlx atomic-agent@latest import codex", "bunx atomic-agent@next import codex",
  "node dist/cli/index.js import codex", "node --trace-warnings dist/cli/index.js import codex", "ATAG import codex",
  "atag $VERB codex", "atomic-agent ${VERB} codex", "atag $(printf import) codex", "atag `printf import` codex",
  "printf import | xargs atag", "xargs -I% atag % codex",
  "env -u ATOMIC_AGENT_TOOL_CHILD atag config get", "env -i atag config get", "env --ignore-environment atag --help",
  "env ATOMIC_AGENT_TOOL_CHILD= atag config get", "ATOMIC_AGENT_TOOL_CHILD= atag config get",
  "sh -c 'unset ATOMIC_AGENT_TOOL_CHILD; atag config get'",
  "env -u ATOMIC_AGENT_TOOL_CHILD node dist/cli/index.js config get",
  "OTHER=fixture ATOMIC_AGENT_TOOL_CHILD= atag config get", "exec -c atag config get",
  "export -n ATOMIC_AGENT_TOOL_CHILD; atag config get",
  "pwsh -Command 'Remove-Item Env:ATOMIC_AGENT_TOOL_CHILD; atag config get'",
  "env --i atag config get", "env --ignore-env atomic-agent config get",
  "env -S '-i atag config get'", "env -S '--ig atag config get'", "env -iu SAMPLE atag config get",
  "set \"ATOMIC_AGENT_TOOL_CHILD=\" & atag config get", "cmd /c \"set ATOMIC_AGENT_TOOL_CHILD=& atag config get\"",
] as const;
it.each(lines)("both classifiers require explicit CLI consent: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  expect(guardVerifyCommand(shellLine, [], process.cwd()).rule).toMatch(/^dangerous\.secrets_/);
});
it.each([
  ["npx", ["atomic-agent@latest", "import", "codex"]], ["node", ["dist/cli/index.js", "import", "codex"]],
  ["atag", ["$VERB", "codex"]], ["env", ["-i", "atag", "config", "get"]],
  ["env", ["-S", "-i atag config get"]],
] as const)("argv classifiers retain the same CLI decision: %s", (cmd, rawArgs) => {
  expect(checkShellCommandGuard({ cmd, rawArgs, cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  expect(guardVerifyCommand(cmd, rawArgs, process.cwd(), undefined, false).rule).toMatch(/^dangerous\.secrets_/);
});
it.each([false, true])("treats a requested marker removal before ordinary CLI as explicit (shell=%s)", shell => {
  const result = guardVerifyRun(parseVerifyRunArgs({ kind: "command", cmd: shell ? "atag config get" : "atag", args: shell ? [] : ["config", "get"], env: { ATOMIC_AGENT_TOOL_CHILD: "" } }), process.cwd());
  expect(result.dangerous[0]?.verdict.rule).toMatch(/^dangerous\.secrets_/);
});
it.each(["atag config get", "node fixture.js import", "echo 'atag import codex'", "xargs echo atag import codex", "env -u UNRELATED atag config get", "atag IMPORT codex", "echo ATOMIC_AGENT_TOOL_CHILD=; atag config get"])("ordinary data and unsupported uppercase subcommands are not import: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_config_import/);
});

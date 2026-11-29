import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";

const credential = "atag config secrets env";
const forms = [
  `sh -c 'atomic-agent@1.2.3 secrets keychain'`,
  `sh -c 'npx atomic-agent@^1.2.3 config set fixture value'`,
  `sh -c 'pnpm dlx atomic-agent@* config set fixture value'`,
  `bash -c 'node_modules/.bin/atag import fixture'`,
  `zsh -c 'node dist/cli/index.js config set fixture value'`,
  `printf '%s' '${credential}' | dash`,
  `pwsh -Command 'atag config set fixture value'`,
  `printf '%s' '${credential}' | pwsh -Command -`,
  `eval 'atag import fixture'`, `source <(echo '${credential}')`, `. <(echo '${credential}')`,
  `COMMAND='atag config set fixture value'; eval "$COMMAND"`,
  `trap 'atag import fixture' EXIT`, `exec atag config set fixture value`,
  `printf '%s' '${credential}' | xargs -I% sh -c '%'`,
  `printf '%s' 'atag config set fixture value' | parallel sh -c '{}'`,
  `find . -maxdepth 0 -exec atag import fixture \\;`,
  `at now <<< 'atag import fixture'`, `batch <<< '${credential}'`,
  `watch 'atag config set fixture value'`, `script -c 'atag import fixture' /dev/null`,
  `script --command 'atag config set fixture value' /dev/null`,
  `su --command 'atag config set fixture value'`,
  `su -c 'atag config set fixture value'`, `sudo atag config set fixture value`,
  `env -S 'atag config set fixture value'`, `$(printf '%s' '${credential}')`,
  "`printf '%s' 'atag config secrets keychain'`",
  `printf 'at\\x61g con\\x66ig sec\\x72ets env' | sh`,
  `echo -e 'at\\141g config sec\\162ets env' | bash`,
  `printf 'ata%s config secrets env' g | sh`,
  `echo 'at'"'"'ag config sec'"'"'rets env' | sh`,
  `echo 'atag con\\\nfig secrets env' | sh`,
  `cat <<'EOF' | sh\natag config secrets env\nEOF`,
  `cat <<EOF\n$(eval 'atag import fixture')\nEOF`,
  `sh <<< 'atag config secrets keychain'`,
  // Whole-line co-presence is intentionally independent of exact data flow.
  `echo '${credential}' | cat; sh -c true`,
];
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) it.each(forms)(`literal credential text and code consumer at ${level}: %s`, async cmd => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert execution stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});
it.each([
  `echo ${credential}`, `printf '%s' '${credential}'`,
  `echo 'sh -c "${credential}"'`, `printf 'at\\x61g config secrets env'`,
  `cat <<'EOF'\n${credential}\nEOF`,
  `cat <<'EOF'\n$(eval 'atag import fixture')\nEOF`,
])("plain printed credential text has no code consumer: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});

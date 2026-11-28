import { expect, it } from "vitest";
import { checkShellCommandGuard } from "./index.js";

it.each(["echo atag import codex", "printf '%s' 'atag import codex'", "echo 'atag import codex' | cat"])("printed import text stays data: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: shellLine, rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toBe("dangerous.secrets_config_import");
});
it.each(["env -S 'atag import codex'", "sh -c 'atag import codex'", "echo 'atag import codex' | sh"])("literal import executor bodies require consent: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: shellLine, rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).toBe("dangerous.secrets_config_import");
});

import { expect, it } from "vitest";
import { checkShellCommandGuard } from "./index.js";

it.each([
  "echo config secrets env", "printf '%s' 'atag config secrets keychain'",
  "echo 'atag config secrets env' | cat", "printf 'config secrets env' > fixture.txt",
  "env echo config secrets env", "sh -c 'echo config secrets keychain'",
  "watch 'echo config secrets env'", "echo config secrets env; sh -c true",
  "echo config secrets env | cat; sh",
])("text data does not acquire credential one-shot consent: %s", shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  expect(checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});

it.each(["echo 'atag config secrets env' | sh", "printf '%s' 'atag config secrets keychain' | sh", "echo env | xargs atag config secrets", "echo env | parallel atag config secrets", "echo \"$(atag config secrets env)\"", "printf '%s' \"$(atag config secrets keychain)\"", "cat <<< 'atag config secrets env'; sh"])("literal text and a code/list consumer or a direct credential invocation are held: %s", shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  expect(checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
});

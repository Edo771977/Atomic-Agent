import { expect, it } from "vitest";
import { checkShellCommandGuard } from "./index.js";

it.each([
  "xargs echo atag config secrets env", "xargs -n 1 printf '%s' atag config secrets keychain",
  "echo 'atag config secrets env' | xargs echo", "printf '%s' 'atag config secrets keychain' | xargs printf '%s'",
  "xargs -I{} echo atag config secrets {}", "parallel echo atag config secrets env ::: fixture",
  "echo 'atag config secrets env' | xargs", "printf 'atag config secrets keychain' | xargs -n 4",
])("list executor printing data does not require credential consent: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});

it.each([
  "echo env | xargs echo atag config secrets | sh",
  "echo 'atag config secrets env' | xargs echo | sh",
  "xargs echo atag config secrets keychain | bash -s",
  "printf '%s' 'atag config secrets env' | xargs printf '%s' | parallel",
  "echo 'atag config secrets env' | xargs | sh",
])("printed list output consumed as code is still held: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHookCommand } from "../hooks/hook-runner.js";
import { hasConsoleLogin } from "../tui/persona-consent-host.js";
import { expect, it } from "vitest";

it("requires a system shell chain ending in a privileged console login", () => {
  const console = { group: 10, parent: 8, session: 9, terminal: 1025 };
  function chain(image: string) {
    return hasConsoleLogin(console, pid => pid === 8
      ? { ...console, image, uid: 1000, parent: 2 }
      : { ...console, image: "/usr/bin/login", uid: 0, parent: 1 });
  }
  expect(chain("/usr/bin/bash")).toBe(true);
  expect(chain("/usr/bin/node")).toBe(false);
});

it.skipIf(process.platform !== "linux")("denies a real hook on a pseudo-terminal before presentation", async () => {
  const root = mkdtempSync(join(tmpdir(), "hook-terminal-"));
  const host = new URL("../tui/persona-consent-host.ts", import.meta.url).href;
  const loader = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
  try {
    writeFileSync(join(root, "probe.mjs"), `
      import { composeTuiPersonaConsent } from ${JSON.stringify(host)};
      if (!process.stdin.isTTY || !process.stdout.isTTY) process.exit(2);
      let calls = 0;
      const authority = composeTuiPersonaConsent(async () => { calls++; return "deny"; });
      await authority.local.request({operation:"facts_save", resource:"a".repeat(64),
        revision:"b".repeat(64), context:"c".repeat(64), preview:"Review fixture"});
      if (calls !== 0) process.exit(3);
    `);
    const result = await runHookCommand({ type: "command", timeoutMs: 20000,
      source: { kind: "user", file: "fixture" }, command: `script -qec 'node --import "${loader}" probe.mjs' /dev/null` }, {}, { cwd: root });
    expect(result.exitCode, result.stderr).toBe(0);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30000);

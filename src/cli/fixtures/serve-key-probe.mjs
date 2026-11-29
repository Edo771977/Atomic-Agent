import { spawnSync } from "node:child_process";
import { Worker } from "node:worker_threads";
import { serveCommand } from "../serve-command.ts";
import { buildCommandEnv } from "../../sandbox/command-env.ts";
import { buildMcpStdioEnv } from "../../mcp/mcp-stdio-env.ts";
import { createApiKeyCommandSource } from "../../llm/provider/openai/api-key-command.ts";

// Fixture-only fake keychain: exercise the real serve/bootstrap/child paths.
if (process.argv.includes("--test-keychain")) {
  process.argv.splice(process.argv.indexOf("--test-keychain"), 1);
  const { defaultSecretKeychain, SecretKeychain, KEYCHAIN_SERVICE } = await import("../../config/secret-store.ts");
  const { createFakeKeyring } = await import("../../config/fake-keyring-test-helpers.ts");
  const { writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const fake = createFakeKeyring();
  fake.store.set(`${KEYCHAIN_SERVICE}/ATOMIC_AGENT_API_KEY`, "w52LegacyKeychain_only_71823");
  writeFileSync(join(process.env.ATOMIC_AGENT_STATE_DIR, "secrets-store.json"), JSON.stringify({store: "keychain", keychainKeys: ["ATOMIC_AGENT_API_KEY"]}));
  const injected = new SecretKeychain(() => fake.module);
  defaultSecretKeychain().read = name => {
    if (name === "ATOMIC_AGENT_API_KEY") throw new Error("serve must not query a legacy owner keychain entry");
    return injected.read(name);
  };
}
const hasKey = "process.stdout.write(String(Object.keys(process.env).some(k => k.toUpperCase() === 'ATOMIC_AGENT_API_KEY')))";
const child = env => {
  const result = spawnSync(process.execPath, ["-e", hasKey], { env, encoding: "utf8", windowsHide: true, timeout: 10_000 });
  if (result.status !== 0) throw new Error("child probe failed");
  return result.stdout;
};
process.on("message", async message => {
  if (message === "stop") { process.emit("SIGTERM"); return; }
  if (message !== "probe") return;
  try {
    const worker = await new Promise((resolve, reject) => {
      const thread = new Worker("const {parentPort} = require('node:worker_threads'); parentPort.postMessage(Object.hasOwn(process.env, 'ATOMIC_AGENT_API_KEY'));", { eval: true });
      thread.once("message", resolve); thread.once("error", reject);
    });
    const helper = await createApiKeyCommandSource([process.execPath, "-e", hasKey], { label: "w52-helper" }).get();
    process.send({ parent: Object.hasOwn(process.env, "ATOMIC_AGENT_API_KEY"),
      ordinary: child(undefined), shell: child(buildCommandEnv()),
      mcp: child(buildMcpStdioEnv(undefined)), helper, worker });
  } catch (error) { process.send({ error: String(error) }); }
});
const code = await serveCommand(process.argv.slice(2));
process.disconnect?.();
process.exit(code);

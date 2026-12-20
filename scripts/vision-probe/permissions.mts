/** Run only on an isolated Linux host with a private primary group and setfacl. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

if (process.env.ATOMIC_AGENT_VISION_E2E !== "1" || process.platform !== "linux" || !process.getuid?.())
  throw Error("Serve Linux non root con ATOMIC_AGENT_VISION_E2E=1");
const uid = process.getuid();
const { checkParents, checkPermissions } = await import("../../src/tools/os/media-text/vision/host.js");
const inspect = (path: string) => lstat(path, {bigint: true});
const denied = {detail:"cartella non protetta"};
for (let i = 0; i < 20; i++) {
  const dir = await mkdtemp(join(homedir(), "vision test "));
  const file = join(dir, "model");
  const check = () => checkParents(dir, uid, inspect);
  const checkFile = async () => checkPermissions(file, await inspect(file), uid);
  try {
    await chmod(dir, 0o775);
    await check();
    await writeFile(file, "test");
    await chmod(file, 0o664);
    await checkFile();
    await chmod(file, 0o666);
    await assert.rejects(checkFile(), {reason:"identity"});
    await chmod(file, 0o664);
    const other = uid === 65534 ? 65533 : 65534;
    execFileSync("/usr/bin/setfacl", ["-m", "u:" + other + ":rw", file]);
    await assert.rejects(checkFile(), denied);
    execFileSync("/usr/bin/setfacl", ["-m", "u:" + other + ":rwx", dir]);
    await assert.rejects(check(), denied);
    execFileSync("/usr/bin/setfacl", ["-b", dir]);
    await check();
    execFileSync("/usr/bin/setfacl", ["-m", "d:u:" + other + ":rwx", dir]);
    await assert.rejects(check(), denied);
    await chmod(dir, 0o755);
    await check();
  } finally { await rm(dir, {recursive:true}); }
}
console.log("20/20");

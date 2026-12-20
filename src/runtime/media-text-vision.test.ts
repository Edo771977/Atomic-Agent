import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { createMediaTextConsumer } from "./media-text-consumer.js";

const inspect = vi.hoisted(() => vi.fn());
vi.mock("node:fs", async original => ({ ...await original<typeof import("node:fs")>(), statSync: inspect }));

it.each(["config", "model", "binary"])("stops before image admission for missing %s", async missing => {
  inspect.mockReset().mockImplementation((path: string) => {
    if (missing === "model" || path.includes("llama-server")) throw Error("PRIVATE_PATH");
    return { isFile: () => true };
  });
  const dir = resolve("PRIVATE_PATH");
  const checkRead = vi.fn();
  const consumer = createMediaTextConsumer({
    vision: () => missing === "config" ? undefined : { modelPath: resolve(dir,"model"), mmprojPath: resolve(dir,"proj") },
    localModelsDataDir: dir, checkRead,
  } as never);
  const result = await consumer.execute("scan.png",{sessionId:"s",workingDir:dir,stepIndex:0,signal:new AbortController().signal},undefined,"vision");
  expect(result.status).toBe("ask-human");
  expect(result.reason).toContain(missing === "config" ? "visione locale non configurata" : missing === "model" ? "mmproj" : "vision/b13494");
  expect(result.reason).not.toContain("PRIVATE_PATH");
  expect(inspect).toHaveBeenCalledTimes(missing === "config" ? 0 : missing === "model" ? 1 : 3);
  expect(checkRead).not.toHaveBeenCalled();
});

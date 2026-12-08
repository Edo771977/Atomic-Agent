import { afterEach, expect, it, vi } from "vitest";
import { createScopedMentions } from "./scoped-mentions.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { buildOsWebFetchTool } from "../tools/os/web/web-fetch.js";
import { isOfflineNetwork } from "../llm/offline-network.js";

afterEach(() => vi.unstubAllEnvs());
function fixture() {
  const run = vi.fn(async (_command: string, args: string[]) => ({ command: "inert-curl", args, exitCode: 0, signal: null,
    stdout: "\n__ATOMIC_WEBFETCH_META__302|text/html|http://10.0.0.5/private|0|", stderr: "", durationMs: 0, timedOut: false, truncated: false, inputTruncated: false }));
  const registry = new ToolRegistry();
  registry.register(buildOsWebFetchTool({ runCommand: run, lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));
  const service = createScopedMentions({ roots: () => [process.cwd()], protectedFiles: () => [], protectedFolders: () => [],
    mask: text => text, onRead() {}, onUntrusted() {}, offline: isOfflineNetwork,
    dispatch: (tool, args, signal) => registry.invoke(tool, args, { workingDir: process.cwd(), sessionId: "url-fixture", stepIndex: 0, signal }) });
  return { run, service };
}
it("rejects a public mention's redirect to a private IP using the actual fork web guard", async () => {
  vi.stubEnv("ATOMIC_AGENT_OFFLINE", "0"); const { run, service } = fixture();
  const result = await service.expand("@https://public.test/start", process.cwd(), new AbortController().signal);
  expect(result).toContain("mention unavailable"); expect(run).toHaveBeenCalledOnce();
  expect(run.mock.calls[0]![1].at(-1)).toBe("https://public.test/start");
});
it("does not reach DNS/curl in offline mode", async () => {
  vi.stubEnv("ATOMIC_AGENT_OFFLINE", "1"); const { run, service } = fixture();
  await service.expand("@https://public.test/start", process.cwd(), new AbortController().signal);
  expect(run).not.toHaveBeenCalled();
});
it.each(["password", "123"])("does not send URL userinfo as credentials: %s", async password => {
  const { run, service } = fixture();
  await service.expand("@https://user:" + password + "@public.test/start", process.cwd(), new AbortController().signal);
  expect(run).not.toHaveBeenCalled();
});

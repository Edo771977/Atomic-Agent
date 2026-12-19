import type { Socket } from "node:net";
import { expect, it, vi } from "vitest";
import { observeListener } from "./host.js";
import type { CoreSessionRecord } from "../../../../local-llm/core/core-state.js";

const { identity } = vi.hoisted(() => ({ identity: vi.fn() }));
vi.mock("../../../../local-llm/core/core-process-identity.js", () => ({ readCoreProcessIdentityAsync: identity }));
vi.mock("../../../../local-llm/core/core-state.js", () => ({
  readCoreBackend: () => ({ binary: "/nested project/linked/llama-server", backend: "cuda" }),
  readCoreJson: () => ({ pid: 123, modelId: "four", launchedAt: 5500 }),
}));
vi.mock("../../../../local-llm/backend-paths.js", () => ({ resolveLaunchFilePath: () => "launch" }));
vi.mock("../../../../local-llm/server/managed-listener-identity.js", () => ({ managedListenerAllowsCredentials: async () => true }));
vi.mock("../../../../local-llm/server/port-holder.js", () => ({
  readExecutablePath: async () => "/nested project/llama-server", runCommand: vi.fn(),
}));
vi.mock("node:fs/promises", () => ({
  stat: async () => ({ isFile: () => true, dev: 1n, ino: 2n }), readFile: async () => "",
}));
vi.mock("node:child_process", () => ({
  execFile(file: string, _args: string[], _: unknown, done: (error: null, out: string) => void) {
    const pair = "127.0.0.1:19091 127.0.0.1:54321";
    done(null, file === "ss" ? pair + " pid=123" : file.includes("lsof") ? "n" + pair.replace(" ", "->")
      : file === "netstat.exe" ? "TCP " + pair + " ESTABLISHED 123" : "llama-server -ngl 99");
    return {};
  },
}));

it.each([4500, 4600, undefined])("reads the OS birth for a matching PID (%s)", async start => {
  identity.mockResolvedValue({ pidStartTimeMs: start });
  const session = { pid: 123, pidStartTimeMs: 4500, model_id: "four" } as CoreSessionRecord;
  const socket = { remotePort: 19091, localPort: 54321, remoteAddress: "127.0.0.1" } as Socket;
  const observed = observeListener("dir", session, socket, new AbortController().signal);
  if (start === 4500) await expect(observed).resolves.toMatchObject({ pid: 123, birth: start });
  else await expect(observed).rejects.toMatchObject({ reason: "identity" });
});

it.each(["boot:123", "boot:124", undefined])("requires matching Linux start ticks (%s)", async id => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: "linux", configurable: true });
  try {
    identity.mockResolvedValue({ pidStartTimeMs: 4400, pidStartId: id });
    const session = { pid: 123, pidStartTimeMs: 4500, model_id: "four", pidStartId: "boot:123" } as CoreSessionRecord & { pidStartId: string };
    const socket = { remotePort: 19091, localPort: 54321, remoteAddress: "127.0.0.1" } as Socket;
    const observed = observeListener("dir", session, socket, new AbortController().signal);
    if (id === "boot:123") await expect(observed).resolves.toMatchObject({ birth: 4400 });
    else await expect(observed).rejects.toMatchObject({ reason: "identity" });
  } finally { Object.defineProperty(process, "platform", platform); }
});

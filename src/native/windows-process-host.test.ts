import { once } from "node:events";
import { createServer } from "node:net";
import { expect, it } from "vitest";
import { windowsListeners, windowsProcess, windowsProcessTable } from "./windows-process.js";

it.runIf(process.platform === "win32" && process.env.ATOMIC_AGENT_WINDOWS_PROCESS_E2E === "1")(
  "matches the real listener, process handle and parent snapshot",
  async () => {
    const server = createServer();
    try {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw Error("No TCP port");
      expect(windowsListeners(address.port)).toEqual([process.pid]);
      const row = windowsProcess(process.pid);
      expect(row?.pidExecutable.toLowerCase()).toBe(process.execPath.toLowerCase());
      const entry = windowsProcessTable()?.get(process.pid);
      expect(entry?.ppid).toBe(process.ppid);
      expect(entry?.startTime).toMatch(/^\d+0$/);
      expect(Number(BigInt(entry!.startTime) / 10000n - 11644473600000n)).toBe(row?.pidStartTimeMs);
    } finally { server.close(); }
  },
);

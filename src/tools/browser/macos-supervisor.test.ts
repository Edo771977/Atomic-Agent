import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { spawnChrome } from "./spawn-chrome.js";

const { access, spawn } = vi.hoisted(() => ({ access: vi.fn(), spawn: vi.fn() }));
vi.mock("node:fs/promises", async original => ({ ...await original<object>(), access, mkdir: vi.fn() }));
vi.mock("node:child_process", async original => ({ ...await original<object>(), spawn }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  spawn.mockReset();
  access.mockReset();
});

const input = { executablePath: "/Volumes/Project space/sub folder/Chrome", userDataDir: "profile",
  cdpPort: 42, readinessTimeoutMs: 200, args: ["--test"] };

function setup() {
  vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
  vi.stubGlobal("fetch", async () => ({ ok: true, text: async () => "" }));
  spawn.mockReturnValue(new EventEmitter());
}

it.each(["ENOENT", "EACCES"])("identifies %s before starting the supervisor", async code => {
  setup();
  access.mockRejectedValue(Object.assign(new Error("hidden-sentinel"), { code }));
  const result = await spawnChrome(input).catch((e: Error) => e.message);
  expect(result).toBe("failed to spawn Chrome: " + code);
  expect(spawn).not.toHaveBeenCalled();
});

it("keeps a lifetime pipe to the supervisor and passes a nested path as one argument", async () => {
  setup();
  await spawnChrome(input);
  expect(spawn).toHaveBeenCalledWith("/bin/sh", expect.arrayContaining([input.executablePath, "--test"]),
    { detached: true, stdio: ["ignore", "pipe", "pipe", "pipe"] });
});

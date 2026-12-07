import { describe, expect, it, vi } from "vitest";
import { launchCommand, parseLaunchArgs, type LaunchCommandDeps } from "./launch-command.js";

function fixture() {
  const write = vi.fn(); const writeErr = vi.fn(); const resolveKey = vi.fn();
  const spawn = vi.fn(); const startServe = vi.fn(); const issueToken = vi.fn(); const findServe = vi.fn();
  const deps: { -readonly [K in keyof LaunchCommandDeps]: LaunchCommandDeps[K] } & { isTTY: () => boolean; ask: () => Promise<string> } = {
    write, writeErr, env: {}, findBinary: () => null, stateDir: () => ".", cwd: () => ".",
    resolveKey, spawn, startServe, issueToken, findServe, isTTY: () => false, ask: vi.fn(async () => ""),
  };
  return { deps, write, writeErr, resolveKey, spawn, startServe, issueToken, findServe };
}

describe("W15.4b bare launch", () => {
  it("parses no name without losing preview options", () => {
    expect(parseLaunchArgs(["--print-env", "--shell", "powershell"])).toMatchObject({ integration: null, printEnv: true, shell: "powershell" });
  });
  it("lists installed state without a terminal, owner resolution, token or server activity", async () => {
    const f = fixture();
    expect(await launchCommand([], f.deps)).toBe(2);
    expect(f.writeErr.mock.calls.flat().join("")).toContain("missing agent name");
    expect(f.writeErr.mock.calls.flat().join("")).toContain("not installed");
    expect(f.write).not.toHaveBeenCalled();
    for (const fn of [f.resolveKey, f.spawn, f.startServe, f.issueToken, f.findServe, f.deps.ask]) expect(fn).not.toHaveBeenCalled();
  });
  it("cancel and an invalid choice start nothing and resolve no credential", async () => {
    for (const answer of ["", "999"]) {
      const f = fixture(); f.deps.isTTY = () => true; f.deps.ask = vi.fn(async () => answer);
      expect(await launchCommand([], f.deps)).toBe(answer === "" ? 0 : 2);
      for (const fn of [f.resolveKey, f.spawn, f.startServe, f.issueToken, f.findServe]) expect(fn).not.toHaveBeenCalled();
    }
  });
  it("a missing selected binary offers instructions and performs no install or login", async () => {
    const f = fixture(); f.deps.isTTY = () => true; f.deps.ask = vi.fn(async () => "codex");
    expect(await launchCommand([], f.deps)).toBe(1);
    expect(f.writeErr.mock.calls.flat().join("")).toContain("not installed");
    for (const fn of [f.resolveKey, f.spawn, f.startServe, f.issueToken, f.findServe]) expect(fn).not.toHaveBeenCalled();
  });
  it("a picked client still verifies the serve identity before owner probe or token issuance", async () => {
    const f = fixture(); f.deps.isTTY = () => true; f.deps.ask = vi.fn(async () => "codex");
    f.deps.findBinary = () => "/trusted/client";
    f.deps.findServe = async () => ({ baseUrl: "http://127.0.0.1:41234", port: 41234, pid: 4242, started: false });
    f.deps.resolveKey = () => ({ key: "synthetic-owner-for-picker" });
    const checkKey = vi.fn(); f.deps.checkKey = checkKey;
    f.deps.verifyServe = async () => false;
    expect(await launchCommand([], f.deps)).toBe(1);
    expect(f.writeErr.mock.calls.flat().join("")).toContain("cannot verify the target serve");
    for (const fn of [checkKey, f.issueToken, f.spawn, f.startServe]) expect(fn).not.toHaveBeenCalled();
  });
  it("refuses marked children before showing choices or asking", async () => {
    const f = fixture(); f.deps.env = { ATOMIC_AGENT_TOOL_CHILD: "1" }; f.deps.isTTY = () => true;
    expect(await launchCommand([], f.deps)).toBe(1);
    expect(f.write).not.toHaveBeenCalled(); expect(f.deps.ask).not.toHaveBeenCalled();
  });
});

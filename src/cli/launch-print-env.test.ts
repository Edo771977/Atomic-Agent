import { describe, expect, it, vi } from "vitest";
import { formatPrintEnv, launchCommand, LAUNCH_HELP, parseLaunchArgs } from "./launch-command.js";
import type { LaunchCommandDeps } from "./launch-command.js";
import type { LaunchPlan } from "./launch-integrations.js";

const secret = "opaque-preview-credential-123456";
const plan: LaunchPlan = {
  env: { ATOMIC_AGENT_TOKEN: secret, JSON_CONFIG: JSON.stringify({ token: secret }), EMPTY_KEY: "" },
  secretEnv: [],
  args: ["--config", JSON.stringify({ token: secret }), "two words", "it'works", "$HOME; Write-Output unexpected"],
};

describe("W15.4a launch preview", () => {
  it("states that Windows previews default to PowerShell even from cmd.exe", () => {
    expect(LAUNCH_HELP).toContain("PowerShell even from cmd.exe");
  });
  it("refuses --shell unless --print-env is selected", () => {
    expect(parseLaunchArgs(["codex", "--shell", "powershell"])).toEqual({ error: "--shell requires --print-env" });
  });
  it("parses explicit supported shells while refusing unsupported syntax", () => {
    expect(parseLaunchArgs(["codex", "--print-env", "--shell", "powershell"])).toMatchObject({ shell: "powershell" });
    expect(parseLaunchArgs(["codex", "--shell=sh", "--print-env"])).toMatchObject({ shell: "posix" });
    for (const value of ["cmd", "unknown", ""]) expect(parseLaunchArgs(["codex", "--shell", value])).toHaveProperty("error");
  });

  it.each(["posix", "powershell"] as const)("masks opaque credentials in argv and non-secret JSON variables before %s quoting", (shell) => {
    const output = formatPrintEnv("C:/Program Files/client.exe", plan, shell);
    expect(output).not.toContain(secret);
    expect(output).toContain("two words");
    if (shell === "powershell") {
      expect(output).toContain("$env:ATOMIC_AGENT_TOKEN = ");
      expect(output).toContain("'it''works'");
      expect(output).toContain("& 'C:/Program Files/client.exe'");
      expect(output).not.toContain("export ");
    } else expect(output).toContain("export ATOMIC_AGENT_TOKEN=");
  });

  it("defaults Windows previews to PowerShell without resolving owner, issuing a token or starting anything", async () => {
    const write = vi.fn(); const resolveKey = vi.fn(); const spawn = vi.fn();
    const startServe = vi.fn(); const issueToken = vi.fn(); const checkKey = vi.fn();
    const deps: LaunchCommandDeps & { platform: NodeJS.Platform } = {
      platform: "win32", write, writeErr: vi.fn(), env: {}, stateDir: () => ".", cwd: () => ".",
      findBinary: () => null, findServe: async () => null, resolveKey, spawn, startServe, issueToken, checkKey,
    };
    expect(await launchCommand(["codex", "--print-env"], deps)).toBe(0);
    expect(write.mock.calls.flat().join("")).toContain("$env:ATOMIC_AGENT_TOKEN = ");
    for (const fn of [resolveKey, spawn, startServe, issueToken, checkKey]) expect(fn).not.toHaveBeenCalled();
  });

  it("refuses marked children before even a preview", async () => {
    const write = vi.fn(); const findServe = vi.fn();
    expect(await launchCommand(["codex", "--print-env", "--shell", "powershell"], {
      env: { ATOMIC_AGENT_TOOL_CHILD: "1" }, write, writeErr: vi.fn(), findServe,
    })).toBe(1);
    expect(write).not.toHaveBeenCalled(); expect(findServe).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";

import { claudeCliAdapter } from "./claude-cli-adapter.js";
import {
  checkCliVersionOnce,
  cliOutdatedMark,
  cliUpdateCommands,
  withCliOutdated,
  type CliVersionVerdict,
} from "./cli-version-check.js";
import type { CliRunOptions, CliRunOutcome } from "./run-cli-completion.js";
import type { CliStreamRunner } from "./stream-cli-completion.js";
import { SubscriptionCliProvider } from "./subscription-cli-provider.js";

/**
 * ATO-2523: a successful turn on an outdated CLI carries `cliOutdated`,
 * which the agent loop turns into the chat's `cli_outdated` event. Before,
 * the verdict was only logged on success.
 */

const outdated: CliVersionVerdict = {
  version: "2.1.0",
  minimum: "2.1.22",
  outdated: true,
  outdatedNoticeVersion: "2.1.0",
  message: "Claude Code 2.1.0 is older than 2.1.22, the oldest version Atomic Agent works with. Update it with `claude update`, then retry.",
};
const current: CliVersionVerdict = { version: "2.1.300", minimum: "2.1.22", outdated: false, message: null };
const SUCCESS = JSON.stringify({ subtype: "success", is_error: false, result: "hi", usage: {} });
const answer = (stdout: string): CliRunOutcome => ({ stdout, stderr: "", exitCode: 0, durationMs: 1 });

describe("the update commands per platform", () => {
  it("offers `claude update` everywhere and no Homebrew on Windows", () => {
    for (const platform of ["darwin", "linux", "win32"] as const) {
      expect(cliUpdateCommands("claude", platform)).toEqual(["claude update"]);
    }
    expect(cliUpdateCommands("codex", "darwin")).toEqual(["npm install -g @openai/codex@latest", "brew upgrade codex"]);
    expect(cliUpdateCommands("codex", "win32")).toEqual(["npm install -g @openai/codex@latest"]);
  });
});

describe("cliOutdatedMark", () => {
  it("marks only a version read and found too old", () => {
    expect(cliOutdatedMark(outdated, "claude", "darwin")).toEqual({
      cli: "claude",
      productName: "Claude Code",
      version: "2.1.0",
      minimum: "2.1.22",
      updateCommands: ["claude update"],
    });
    expect(cliOutdatedMark(current, "claude", "darwin")).toBeNull();
    expect(cliOutdatedMark({ version: null, minimum: "2.1.22", outdated: false, message: null }, "claude")).toBeNull();
    expect(cliOutdatedMark(null, "codex")).toBeNull();
  });

  it("leaves a completion alone without a mark", () => {
    const result = { content: "x" } as never;
    expect(withCliOutdated(result, null)).toBe(result);
  });
});

describe("SubscriptionCliProvider marks a successful turn on an outdated CLI", () => {
  it("on a buffered run", async () => {
    const claude = new SubscriptionCliProvider({
      id: "claude-cli",
      descriptor: claudeCliAdapter,
      cwd: "/tmp",
      runCliImpl: async () => answer(SUCCESS),
      versionCheck: async () => outdated,
    });
    const done = await claude.complete({ prompt: "p" } as never);
    expect(done.content).toBe("hi");
    expect(done.cliOutdated).toMatchObject({ cli: "claude", version: "2.1.0", minimum: "2.1.22", updateCommands: ["claude update"] });
  });

  it("on a streamed run", async () => {
    const streamCliImpl: CliStreamRunner = async function* () {
      yield JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "hi", usage: {} });
    };
    const provider = new SubscriptionCliProvider({
      id: "claude-cli",
      descriptor: claudeCliAdapter,
      cwd: "/tmp",
      streamCliImpl,
      versionCheck: async () => outdated,
    });
    const iterator = provider.completeStream({ prompt: "p" } as never);
    let next = await iterator.next();
    while (!next.done) next = await iterator.next();
    expect(next.value.cliOutdated).toMatchObject({ cli: "claude", version: "2.1.0" });
  });

  it("not on a current CLI", async () => {
    const provider = new SubscriptionCliProvider({
      id: "claude-cli",
      descriptor: claudeCliAdapter,
      cwd: "/tmp",
      runCliImpl: async () => answer(SUCCESS),
      versionCheck: async () => current,
    });
    const done = await provider.complete({ prompt: "p" } as never);
    expect(done.cliOutdated).toBeUndefined();
  });
});

describe("the outdated notice uses the executed CLI selection", () => {
  it.each([false, true])("uses the same pinned binary, cwd and adapter policy (streamed=%s)", async streamed => {
    const seen: CliRunOptions[] = [];
    const binPath = `fixture/explicit-claude-path-${streamed}`;
    const provider = new SubscriptionCliProvider({
      id: "claude-fixture",
      descriptor: claudeCliAdapter,
      binPath,
      cwd: "/synthetic-project",
      versionCheck: checkCliVersionOnce,
      runCliImpl: async (options) => {
        seen.push(options);
        return answer(options.args[0] === "--version" ? "2.1.0 (Claude Code)\nignored diagnostic text" : SUCCESS);
      },
      streamCliImpl: async function* (options) {
        seen.push(options);
        yield JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "hi", usage: {} });
      },
    });
    const request = { prompt: "p", maxOutputTokens: 10 };
    let done;
    if (streamed) {
      const iterator = provider.completeStream(request);
      let chunk = await iterator.next();
      while (!chunk.done) chunk = await iterator.next();
      done = chunk.value;
    } else {
      done = await provider.complete(request);
    }
    const [probe, inference] = seen;
    expect(seen).toHaveLength(2);
    expect(probe?.args).toEqual(["--version"]);
    expect(probe?.timeoutMs).toBeLessThanOrEqual(3_000);
    expect(probe?.maxOutputBytes).toBeLessThanOrEqual(64 * 1024);
    expect(inference?.args).not.toContain("--version");
    const launch = {binary: binPath, cwd: "/synthetic-project",
      subscriptionCli: "claude", stripEnv: claudeCliAdapter.billingEnvKeys};
    expect(probe).toMatchObject(launch);
    expect(inference).toMatchObject(launch);
    expect(done.cliOutdated).toEqual({cli:"claude",productName:"Claude Code",version:"2.1.0",
      minimum:"2.1.22",updateCommands:["claude update"]});
  });
});

describe("adapter evidence for the outdated notice", () => {
  it.each([
    { name:"old launcher and current Claude", cli:"claude", stdout:"launcher 0.1.0\n2.1.300 (Claude Code)", stderr:"", legacy:"0.1.0", notice:null },
    { name:"current launcher and old Claude", cli:"claude", stdout:"launcher 89.2.0", stderr:"2.1.0 (Claude Code)\r\n", legacy:"89.2.0", notice:"2.1.0" },
    { name:"old canonical Claude", cli:"claude", stdout:"2.1.0 (Claude Code)", stderr:"", legacy:"2.1.0", notice:"2.1.0" },
    { name:"old canonical Codex", cli:"codex", stdout:"codex-cli 0.121.0", stderr:"", legacy:"0.121.0", notice:"0.121.0" },
    { name:"old canonical Codex prerelease", cli:"codex", stdout:"codex-cli 0.121.0-beta.1", stderr:"", legacy:"0.121.0", notice:"0.121.0" },
    { name:"conflicting canonical Claude", cli:"claude", stdout:"2.1.0 (Claude Code)", stderr:"2.1.300 (Claude Code)", legacy:"2.1.0", notice:null },
    { name:"same canonical Codex in both streams", cli:"codex", stdout:"codex-cli 0.121.0", stderr:"codex-cli 0.121.0", legacy:"0.121.0", notice:"0.121.0" },
    { name:"launcher only", cli:"claude", stdout:"launcher 0.1.0", stderr:"", legacy:"0.1.0", notice:null },
    { name:"foreign adapter only", cli:"codex", stdout:"2.1.0 (Claude Code)", stderr:"launcher 0.1.0", legacy:"2.1.0", notice:null },
    { name:"version on a decorated log line", cli:"codex", stdout:"[launcher] codex-cli 0.121.0", stderr:"", legacy:"0.121.0", notice:null },
  ] as const)("projects $name without changing the legacy verdict", async ({name,cli,stdout,stderr,legacy,notice}) => {
    const verdict = await checkCliVersionOnce({
      cli,
      productName: cli === "claude" ? "Claude Code" : "Codex",
      binary: name,
      cwd: "/synthetic-project",
      run: async () => ({...answer(stdout), stderr}),
      installHint:"fixture", authHint:"fixture", stripEnv:[], platform:"win32",
    });
    expect(verdict.version).toBe(legacy);
    const mark = cliOutdatedMark(verdict,cli,"win32");
    expect(mark?.version ?? null).toBe(notice);
    if (mark !== null) {
      expect(mark).toEqual({cli,version:notice,
        productName: cli === "claude" ? "Claude Code" : "Codex",
        minimum: cli === "claude" ? "2.1.22" : "0.122.0",
        updateCommands: cli === "claude" ? ["claude update"] : ["npm install -g @openai/codex@latest"],
      });
    }
  });
});

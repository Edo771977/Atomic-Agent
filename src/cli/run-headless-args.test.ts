import { describe, expect, it } from "vitest";

import { parseRunArgs } from "./run-agent.js";

/** ATO-2307: the headless flags of `atomic-agent run`. */
describe("run headless flags", () => {
  it("defaults to the text chat with nothing pinned or resumed", () => {
    expect(parseRunArgs([])).toMatchObject({
      outputFormat: "text",
      model: null,
      resume: null,
      outputLastMessage: null,
      prompt: null,
    });
  });

  it("reads every headless flag beside the old ones", () => {
    expect(
      parseRunArgs([
        "--output-format", "json",
        "--model", "openai:gpt-5",
        "--resume", "s-abc",
        "-o", "last.txt",
        "--max-steps", "4",
      ]),
    ).toMatchObject({
      outputFormat: "json",
      model: "openai:gpt-5",
      resume: "s-abc",
      outputLastMessage: "last.txt",
      maxSteps: 4,
    });
  });

  it("takes --json as stream-json and --continue as the latest chat", () => {
    expect(parseRunArgs(["--json", "-c"])).toMatchObject({
      outputFormat: "stream-json",
      resume: "latest",
    });
  });

  it("joins positional words into one prompt", () => {
    expect(parseRunArgs(["count", "files", "--json", "in src"])).toMatchObject({
      prompt: "count files in src",
      outputFormat: "stream-json",
    });
  });

  it("refuses a bad format, a missing value and an unknown flag", () => {
    expect(parseRunArgs(["--output-format", "yaml"])).toEqual({
      error: "--output-format must be text, json or stream-json",
    });
    expect(parseRunArgs(["--model"])).toEqual({
      error: "--model needs a model id or <provider>:<model>",
    });
    expect(parseRunArgs(["--resume", "--json"])).toEqual({ error: "--resume needs a chat id" });
    expect(parseRunArgs(["-o"])).toEqual({ error: "-o needs a file path" });
    expect(parseRunArgs(["--nope"])).toEqual({ error: "unknown flag: --nope" });
  });

  it("refuses resuming an incognito chat and an empty prompt", () => {
    expect(parseRunArgs(["--incognito", "--resume", "s-1"])).toEqual({
      error: "--incognito starts a new chat, so it cannot run with --resume or --continue",
    });
    expect(parseRunArgs(["  "])).toEqual({ error: "the prompt argument is empty" });
  });
});

it("accepts prompt files and refuses mixing input sources", () => {
  expect(parseRunArgs(["--prompt-file", "-"])).toMatchObject({ promptFile: "-", prompt: null });
  expect(parseRunArgs(["--prompt-file", "task.txt"])).toMatchObject({ promptFile: "task.txt" });
  expect(parseRunArgs(["--prompt-file"])).toHaveProperty("error");
  expect(parseRunArgs(["--prompt-file", "a", "words"])).toHaveProperty("error");
  expect(parseRunArgs(["--prompt-file", "a", "--prompt-file", "b"])).toHaveProperty("error");
});


describe("#2001 restrictive tool list flags", () => {
  it("parses repeated allow/deny lists without changing approvals", () => {
    expect(parseRunArgs(["--allowed-tools", "os.fs.read, os.fs.*", "--allowed-tools", "verify.*", "--disallowed-tools", "os.fs.write"]))
      .toMatchObject({ allowedTools: ["os.fs.read", "os.fs.*", "verify.*"], disallowedTools: ["os.fs.write"], noApproval: false });
  });
  it.each(["--allowed-tools", "--disallowed-tools"])("rejects absent or empty values for %s", flag => {
    expect(parseRunArgs([flag])).toHaveProperty("error");
    expect(parseRunArgs([flag, " , "])).toHaveProperty("error");
  });
});


it("#2001 ephemeral uses the private session contract and refuses every resume spelling", () => {
  expect(parseRunArgs(["--ephemeral"])).toMatchObject({ ephemeral: true, incognito: true });
  for (const flags of [["--resume", "s-fixture"], ["--continue"], ["--session", "s-fixture"]]) {
    expect(parseRunArgs(["--ephemeral", ...flags])).toHaveProperty("error");
  }
});

it("names the private flag actually used in every resume conflict", () => {
  for (const flag of ["--ephemeral", "--incognito"]) {
    for (const resume of [["--session", "fixture"], ["--resume", "fixture"], ["--continue"]]) {
      const parsed = parseRunArgs([flag, ...resume]);
      expect(parsed).toHaveProperty("error");
      expect((parsed as {error: string}).error).toContain(flag);
    }
  }
});
it("requires a positional prompt for explicit stdin context", () => {
  expect(parseRunArgs(["--stdin-context", "hello"])).toMatchObject({ stdinContext: true });
  expect(parseRunArgs(["--stdin-context"])).toHaveProperty("error");
  expect(parseRunArgs(["--stdin-context", "--prompt-file", "-"])).toHaveProperty("error");
});

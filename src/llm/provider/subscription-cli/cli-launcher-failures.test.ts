import { describe, expect, it } from "vitest";

import { isExpectedSubscriptionCliFailure } from "../../../error-reporting/subscription-cli-expected.js";
import { extractSubscriptionCliFailureTags } from "../../../error-reporting/subscription-cli-failure-tag.js";
import { claudeCliAdapter } from "./claude-cli-adapter.js";
import { codexCliAdapter } from "./codex-cli-adapter.js";
import { mapCliFailure, SubscriptionCliNotInstalledError } from "./subscription-cli-errors.js";

const failure = (stderr: string) => mapCliFailure({
  binary: "codex", installHint: "inert install advice", authHint: "inert auth advice",
  stdout: "", stderr, exitCode: 127, timedOut: false, truncated: false, inputTruncated: false, timeoutMs: 1000, maxOutputBytes: 1024,
});

describe("launcher diagnostics without executing a vendor", () => {
  it("classifies an unexplained exit 127 and still reports the failed launcher", () => {
    const error = failure("inert launcher failure");
    expect(extractSubscriptionCliFailureTags(error)).toMatchObject({ cli_failure: "exited", cli_exit_code: "127", cli_reason: "command_not_found" });
    expect(isExpectedSubscriptionCliFailure(error)).toBe(false);
    expect(error.message).toContain("Exit code 127");
  });

  it("recognizes GNU env's curly quotes without putting raw output into tags", () => {
    const error = failure("/usr/bin/env: ‘node’: No such file or directory; inert-private-path-sentinel");
    const tags = extractSubscriptionCliFailureTags(error);
    expect(tags).toMatchObject({ cli_reason: "node_missing", cli_exit_code: "127" });
    expect(JSON.stringify(tags)).not.toContain("sentinel");
    expect(error.message).toContain("Node.js");
  });

  it("treats a missing CLI as setup advice through a cause wrapper", () => {
    const missing = new SubscriptionCliNotInstalledError("inert-binary", "inert install advice");
    expect(isExpectedSubscriptionCliFailure(new Error("inert wrapper", { cause: missing }))).toBe(true);
    expect(isExpectedSubscriptionCliFailure(new Error("inert generic spawn failure"))).toBe(false);
  });

  it.each([claudeCliAdapter, codexCliAdapter])("gives $cli the platform install command and binary-path setting", (adapter) => {
    expect(adapter.installHint).toContain("llm.providers[].subscriptionCli.binPath");
    if (process.platform === "win32") {
      expect(adapter.installHint).toContain("PowerShell");
      expect(adapter.installHint).toContain(adapter.cli === "claude" ? "claude.exe" : "codex.cmd");
    } else {
      expect(adapter.installHint).toContain("Terminal");
    }
  });
});

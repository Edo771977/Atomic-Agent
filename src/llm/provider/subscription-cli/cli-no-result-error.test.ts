import { describe, expect, it } from "vitest";

import { classifyFailure } from "../../reliability/index.js";
import { noResultEnvelopeError } from "./cli-no-result-error.js";
import { SubscriptionCliInvocationError } from "./subscription-cli-errors.js";

describe("noResultEnvelopeError (ATO-2522)", () => {
  it("is a typed CLI failure with a fixed kind and exit code 0", () => {
    const err = noResultEnvelopeError("claude");
    expect(err).toBeInstanceOf(SubscriptionCliInvocationError);
    expect(classifyFailure(err)).toBe("tool");
    expect(err).toMatchObject({ failureKind: "no_result_envelope", exitCode: 0, accountStateConfirmed: false });
    expect(err.message).toMatch(/^Claude Code finished without sending a final result/);
    expect(err.message).toContain("Send the message again");
    expect(err.message).toContain("claude update");
    expect(err.message).not.toContain("envelope");
  });

  it("uses fixed advice appropriate for the adapter and platform", () => {
    const win = noResultEnvelopeError("codex", null, "win32");
    const unix = noResultEnvelopeError("codex", null, "darwin");
    expect(win.message).toContain("@openai/codex@latest");
    expect(win.message).not.toContain("brew");
    expect(unix.message).toContain("brew upgrade codex");
  });

  it("adds version context only from bounded, adapter-identified evidence", () => {
    const verdict = {
      version: "0.1.0", minimum: "2.1.22", outdated: true, message: "private legacy launcher note",
    };
    const ambiguous = noResultEnvelopeError("claude", verdict);
    expect(ambiguous).not.toHaveProperty("cliVersionOutdated");
    expect(ambiguous.message).not.toMatch(/legacy launcher|0\.1\.0/);
    const canonical = noResultEnvelopeError("claude", { ...verdict, outdatedNoticeVersion: "2.1.10" });
    expect(canonical).toMatchObject({ cliVersionOutdated: true, failureKind: "no_result_envelope" });
    expect(canonical.message).toContain("Claude Code 2.1.10 is older than 2.1.22");
    expect(canonical.message).not.toMatch(/legacy launcher|0\.1\.0/);
  });

  it("keeps its kind even when the words look like a limit", () => {
    expect(new SubscriptionCliInvocationError("usage limit reached", 0, "no_result_envelope").failureKind)
      .toBe("no_result_envelope");
  });
});

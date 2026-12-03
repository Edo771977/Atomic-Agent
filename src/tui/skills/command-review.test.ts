import { describe, expect, it } from "vitest";
import { CommandReview } from "./command-review.js";

describe("individual TUI command review", () => {
  const scope = { session: "s", birth: "born", folder: "fixture" };
  it("submits exactly the preview once, including a literal mention", () => {
    const review = new CommandReview();
    const text = "Reviewed @fixture\nline two";
    const preview = review.stage(scope, text);
    expect(preview.text).toBe(text);
    expect(review.consume(scope, preview.code)).toBe(text);
    expect(() => review.consume(scope, preview.code)).toThrow();
  });
  it.each(["session", "birth", "folder"] as const)("invalidates a changed %s", key => {
    const review = new CommandReview();
    const preview = review.stage(scope, "sample");
    expect(() => review.consume({ ...scope, [key]: "other" }, preview.code)).toThrow();
    expect(() => review.consume(scope, preview.code)).toThrow();
  });
  it("revokes the earlier preview and rejects a control or oversized payload", () => {
    const review = new CommandReview();
    const first = review.stage(scope, "first");
    review.stage(scope, "second");
    expect(() => review.consume(scope, first.code)).toThrow();
    expect(() => review.stage(scope, "\u001b[0m")).toThrow();
    expect(() => review.stage(scope, "a".repeat(8193))).toThrow();
  });
});

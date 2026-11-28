import { describe, expect, it } from "vitest";
import { redactProviderDetail } from "./redact-provider-detail.js";
describe("credential detail redaction", () => {
  it("keeps Bearer authentication prose readable", () => {
    expect(redactProviderDetail("Bearer authentication is required")).toBe("Bearer authentication is required");
  });
  it("masks a plausible echoed token", () => {
    expect(redactProviderDetail("echo Bearer abc-def123456" )).not.toContain("abc-def123456");
  });
  it("masks a long alphabetic Bearer token", () => {
    expect(redactProviderDetail("echo Bearer abcdefghijklmnopqrstuvwxyzABCDEF"))
      .not.toContain("abcdefghijklmnopqrstuvwxyzABCDEF");
  });
  it.each([
    "BEARER abcdefghijklmnopqrstuvwxyzABCDEF",
    "Bearer abcdefgh12+mnopqr/stuvwx==",
    "bEaReR abcdefgh12+mnopqr/stuvwx==",
  ])("masks the complete case-insensitive/base64 header %s", header => {
    expect(redactProviderDetail(`echo ${header}`)).toBe("echo ***");
  });
  it.each(["abc", "x"])("always masks a known key, including %s", key => {
    expect(redactProviderDetail(`key=${key}`, key)).not.toContain(key);
  });
});

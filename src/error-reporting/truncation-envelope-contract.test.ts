import { describe, expect, it } from "vitest";
import { ModelError } from "../llm/reliability/llm-failures.js";
import { scrubError } from "./error-scrubber.js";
import { buildEnvelope } from "./sentry-envelope.js";
import { parseSentryDsn } from "./sentry-config.js";

const DSN = parseSentryDsn("https://public-fixture@errors.invalid/7")!;
const META = { installId: "fixture-install", release: "fixture", platform: "win32" };
const PRIVATE = "fixture-private-cut-tool";

function envelope(part: string, repeated: string) {
  const detail = { cause: "reply_cap" as const, promptTokens: 10, completionTokens: 256,
    requestedMaxTokens: 256, part, cutTool: PRIVATE };
  // Deliberately include untrusted runtime metadata, without invoking a reporter.
  const error = Object.assign(new ModelError("truncated", "Raw reply " + PRIVATE), { truncation: detail, repeatedCut: repeated });
  const body = buildEnvelope(DSN, scrubError(error, { source: "llm_failure" }), META).body;
  return { body, event: JSON.parse(body.trim().split("\n")[2]!) as { tags: Record<string, string> } };
}

describe("W10.3a complete reporting envelope", () => {
  for (const part of ["reasoning", "tool_call", "text"]) for (const repeated of ["cut", "loop"]) {
    it(`keeps only enums for ${part}/${repeated}`, () => {
      const { body, event } = envelope(part, repeated);
      expect(event.tags.cut_part).toBe(part);
      expect(event.tags.cut_repeated).toBe(repeated);
      expect(body).not.toContain(PRIVATE);
      expect(body).not.toContain("cutTool");
      expect(body).not.toContain("Raw reply");
    });
  }
  it.each([PRIVATE, "tool_call\n" + PRIVATE])("drops arbitrary metadata: %s", value => {
    const { body, event } = envelope(value, value);
    expect(event.tags.cut_part).toBeUndefined();
    expect(event.tags.cut_repeated).toBeUndefined();
    expect(body).not.toContain(PRIVATE);
    expect(body).not.toContain("cutTool");
  });
});

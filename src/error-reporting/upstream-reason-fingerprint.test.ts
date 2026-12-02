import { describe, expect, it } from "vitest";
import type { ScrubbedErrorEvent } from "./error-scrubber.js";
import { parseSentryDsn } from "./sentry-config.js";
import { buildEnvelope, buildFingerprint } from "./sentry-envelope.js";

const event: ScrubbedErrorEvent = { errorType: "TransportError", source: "llm_failure", category: "transport", frames: [] };
const dsn = parseSentryDsn("https://pub@o1.ingest.sentry.io/7")!;
const meta = { installId: "test", release: "test", platform: "linux" };

describe("provider refusal fingerprint vocabulary", () => {
  it("only splits issues on admitted reason words", () => {
    const plain = buildFingerprint(event);
    const reason = "out_of_credit";
    expect(buildFingerprint({ ...event, upstreamReason: reason })).toEqual([...plain.slice(0, -1), reason, plain.at(-1)]);
  });

  it.each(["private-fixture", "__proto__", "toString", "", "MODEL_NOT_FOUND"])(
    "keeps an unrecognized reason out of the envelope and the limiter fingerprint", upstreamReason => {
      const altered = { ...event, upstreamReason };
      const payload = JSON.parse(buildEnvelope(dsn, altered, meta).body.trim().split("\n")[2]!);
      expect(payload.tags.upstream_reason).toBeUndefined();
      expect(payload.fingerprint).toEqual(buildFingerprint(event));
      expect(buildFingerprint(altered)).toEqual(buildFingerprint(event));
    },
  );
});

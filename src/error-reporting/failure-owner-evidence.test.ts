import { describe, expect, it } from "vitest";
import { scrubError, type ScrubbedErrorEvent } from "./error-scrubber.js";
import { buildEnvelope, buildFingerprint } from "./sentry-envelope.js";
import { parseSentryDsn } from "./sentry-config.js";

function report(status: number, url?: string, body: Record<string, unknown> = {}) {
  const err = Object.assign(new Error("synthetic"), { status, url, body });
  return scrubError(err, { source: "llm_failure", category: "transport" });
}

describe("failure ownership at the privacy boundary", () => {
  it.each([undefined, "invalid url", "https:api.openai.com", "https://api.open\nai.com", "http://127.0.0.1:1234", "http://10.2.3.4", "https://third-party.example", "ftp://api.openai.com"])(
    "requires a known HTTP provider for account attribution (%s)", url => {
      for (const status of [400, 401, 402, 403, 404, 413, 429]) {
        expect(report(status, url, { code: "authentication_error", message: "Invalid API key" }).failureOwner).toBe("unknown");
      }
    },
  );
  it("requires the refusal and the cloud URL on the same error link", () => {
    const err = Object.assign(new Error("synthetic"), {
      status: 401, cause: Object.assign(new Error("separate"), { url: "https://api.openai.com", status: 503 }),
    });
    expect(scrubError(err, { source: "llm_failure" }).failureOwner).toBe("unknown");
  });
  it.each([{ type: "authentication_error" }, { code: "unsupported_parameter" }])("isolates structured evidence from unrelated causes", body => {
    const err = Object.assign(new Error("synthetic"), {
      status: 400, url: "https://api.openai.com", cause: Object.assign(new Error("separate"), { status: 503, body }),
    });
    expect(scrubError(err, { source: "llm_failure" }).failureOwner).toBe("unknown");
  });
  it("uses explicit structured provider evidence and status without inferring an account from prose", () => {
    const cloud = "https://api.openai.com/v1";
    expect(report(401, cloud).failureOwner).toBe("person");
    expect(report(400, cloud, { type: "authentication_error" }).failureOwner).toBe("person");
    expect(report(400, cloud, { code: "unsupported_parameter" }).failureOwner).toBe("ours");
    for (const message of ["invalid API key", "out of credits", "model not found", "tool schema invalid"]) {
      expect(report(400, cloud, { message }).failureOwner).toBe("unknown");
    }
  });
  it("keeps the owner outside the fingerprint and drops non-vocabulary values on the wire", () => {
    const event = report(401, "https://api.openai.com");
    const polluted = { ...event, failureOwner: "private-fixture" } as unknown as ScrubbedErrorEvent;
    const dsn = parseSentryDsn("https://pub@o1.ingest.sentry.io/7")!;
    expect(buildEnvelope(dsn, polluted, { installId: "test", release: "test", platform: "linux" }).body).not.toContain("private-fixture");
    expect(buildFingerprint(event)).toEqual(buildFingerprint(polluted));
  });
});

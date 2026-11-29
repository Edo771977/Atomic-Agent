import { homedir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { redactRunJsonEvent } from "./run-json-redaction.js";

it("preserves URLs and prose around Windows and POSIX paths", () => {
  const text = "See https://example.com/docs for details. Then open /etc/hosts and continue…";
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toBe(
    "See https://example.com/docs for details. Then open [redacted:path] and continue…",
  );
  const mixed = String.raw`Use C:/x and C:\work\file.txt, then /etc/hosts. Continue at http://example.com/a?q=/keep.`;
  expect(redactRunJsonEvent({ type: "message", text: mixed }, []).text).toBe(
    "Use [redacted:path] and [redacted:path], then [redacted:path]. Continue at http://example.com/a?q=/keep.",
  );
  expect(redactRunJsonEvent({ type: "message", text: "https://alice:password@example.com/docs and /tmp/x! done" }, []).text)
    .toBe("https://[redacted:credential]@example.com/docs and [redacted:path]! done");
});

it("projects start cwd under home as ~/relative and elsewhere as the folder name", () => {
  expect(redactRunJsonEvent({ type: "start", cwd: join(homedir(), "projects", "demo") }, []).cwd).toBe("~/projects/demo");
  expect(redactRunJsonEvent({ type: "start", cwd: homedir() }, []).cwd).toBe("~");
  expect(redactRunJsonEvent({ type: "start", cwd: "/workspace/demo" }, []).cwd).toBe("demo");
  expect(redactRunJsonEvent({ type: "start", cwd: String.raw`Z:\workspace\demo` }, []).cwd).toBe("demo");
});

it("masks camelCase token fields recursively without masking usage counts", () => {
  const args = { sessionToken: "opaque-session", accessToken: "opaque-access", refreshToken: "opaque-refresh", nested: [{ access_token: "opaque-snake" }], inputTokens: 12 };
  expect(redactRunJsonEvent({ type: "tool_call", args }, []).args).toEqual({
    sessionToken: "[redacted:credential]", accessToken: "[redacted:credential]", refreshToken: "[redacted:credential]",
    nested: [{ access_token: "[redacted:credential]" }], inputTokens: 12,
  });
});

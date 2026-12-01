import { homedir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { redactRunJsonEvent } from "./run-json-redaction.js";

it("preserves URLs and prose around Windows and POSIX paths", () => {
  const text = "See https://example.com/docs for details. Then open /etc/hosts and continue…";
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toBe(
    "See https://example.com/docs for details. Then open [redacted:path] and continue…",
  );
  // Main's POSIX extent also masks the next word unless it is a conjunction
  // with a following word, or the beginning of a URL.
  const mixed = String.raw`Use C:/x and C:\work\file.txt, then /etc/hosts. Continue at http://example.com/a?q=keep.`;
  expect(redactRunJsonEvent({ type: "message", text: mixed }, []).text).toBe(
    "Use [redacted:path] and [redacted:path], then [redacted:path] at http://example.com/a?q=keep.",
  );
  expect(redactRunJsonEvent({ type: "message", text: "https://alice:password@example.com/docs and /tmp/x! done" }, []).text)
    .toBe("https://[redacted:credential]@example.com/docs and [redacted:path]");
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

it.each([
  ["file:///etc/passwd and more", "[redacted:path] and more"],
  ["ssh://git@host/home/alice/repo", "[redacted:path]"],
  ["smb://server/share/home/alice", "[redacted:path]"],
  ["vscode://file/home/alice/x.ts:10", "[redacted:path]"],
  ["custom://host/private/data", "[redacted:path]"],
  ["dir:/home/alice/.ssh/id_rsa", "dir:[redacted:path]"],
  ["cwd:/home/alice/project", "cwd:[redacted:path]"],
  [String.raw`C:\Users\John Smith\Documents\secret.txt`, "[redacted:path]"],
  ['"/home/John Smith/secret.txt"', '\"[redacted:path]\"'],
  [String.raw`'C:\Program Files\App\key.pem'`, "'[redacted:path]'"],
  ["https://alice:p@ss@example.com/docs", "https://[redacted:credential]@example.com/docs"],
  ["https://example.com/docs?redirect=/home/alice/x&keep=yes", "https://example.com/docs?redirect=[redacted:path]&keep=yes"],
  ["https://example.com/@fs/home/alice/x.ts", "https://example.com/@fs/[redacted:path]"],
  ["Open `/etc/hosts` and continue.", "Open `[redacted:path]` and continue."],
])("redacts full private location %s", (text, expected) => {
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toBe(expected);
});

it("masks spaced filesystem URLs without consuming prose or a following HTTP URL", () => {
  const text = "file:///home/John Smith/private/key and more https://example.com/docs then /etc/hosts";
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toBe(
    "[redacted:path] and more https://example.com/docs then [redacted:path]",
  );
});

it("stops a bare path before a following URL scheme", () => {
  for (const url of ["https://example.com/report", "http://example.com/report"]) {
    expect(redactRunJsonEvent({ type: "message", text: `Saved to /home/alice/out.txt ${url}` }, []).text)
      .toBe(`Saved to [redacted:path] ${url}`);
  }
});

it.each(["https://u:p#ss@host/x", "https://u:p/ss@host/x"])("masks malformed userinfo completely in %s", text => {
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toBe("https://[redacted:credential]@host/x");
});
it("preserves ordinary ports without userinfo and masks ambiguous colon plus at signs", () => {
  expect(redactRunJsonEvent({ type: "message", text: "https://example.com:8443/path" }, []).text).toBe("https://example.com:8443/path");
  expect(redactRunJsonEvent({ type: "message", text: "https://u:p@host/a#email@team" }, []).text).toBe("https://[redacted:credential]@team");
});

it.each([
  "https://u:p?ss@host.example/x",
  "https://u:p@ss#frag@host.example/x",
  "https://user:pa ss@host.example/x",
  "https://u:p#ss@host.example/x",
  "https://u:p/ss@host.example/x",
  "https://alice:p@ss@host.example/x",
])("redacts malformed same-line userinfo through the final at sign: %s", text => {
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toBe("https://[redacted:credential]@host.example/x");
});
it("does not join credentials or at signs across line boundaries", () => {
  const text = "https://user:private\ncontact@host.example";
  expect(redactRunJsonEvent({ type: "message", text }, []).text).toContain("\ncontact@host.example");
});

it.each([
  "https://u:123?ss@host.example/x",
  "https://example.com:8443/path https://user:pa ss@host.example/x",
])("does not let a numeric prefix bypass same-line credential masking: %s", text => {
  expect(redactRunJsonEvent({ type: "message", text }, []).text).not.toMatch(/123|pa ss/);
});

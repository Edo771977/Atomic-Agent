import { describe, expect, it } from "vitest";

import { classifyFailureOwner, requestFailureOwner } from "./failure-owner.js";

describe("classifyFailureOwner (ATO-2419)", () => {
  it.each([
    ["bad key", 401, undefined, "person"],
    ["forbidden", 403, undefined, "person"],
    ["no credit", 402, undefined, "person"],
    ["model id", 404, "model_not_found", "person"],
    ["plan size", 413, undefined, "person"],
    ["rate limit", 429, undefined, "person"],
    ["explicit key refusal", 400, "API_KEY_INVALID", "person"],
    ["OpenAI quota", 429, "insufficient_quota", "person"],
    ["context too long", 400, "context_length_exceeded", "ours"],
    ["schema", 400, "invalid_json_schema", "ours"],
    ["parameter", 422, "unsupported_parameter", "ours"],
    ["server error", 500, undefined, "provider"],
    ["overloaded", 529, undefined, "provider"],
    ["timeout", 408, undefined, "provider"],
    ["unknown wording", 400, "other", "unknown"],
    ["no body", 400, undefined, "unknown"],
  ] as const)("%s", (_label, status, code, expected) => {
    expect(classifyFailureOwner(status, code, undefined, true)).toBe(expected);
  });

  it("recognizes structured request errors on private endpoints", () => {
    expect(classifyFailureOwner(400, "invalid_json_schema", undefined, false)).toBe("ours");
  });
  it("names no owner without an HTTP error status", () => {
    for (const status of [undefined, 200, NaN, 400.5, 600]) {
      expect(classifyFailureOwner(status, undefined, undefined, true)).toBeUndefined();
    }
  });
});

describe("requestFailureOwner", () => {
  it("reads the first url on the cause chain", () => {
    const local = Object.assign(new Error("wrapper"), {
      cause: Object.assign(new Error("inner"), { url: "http://127.0.0.1:9931/v1/chat/completions" }),
    });
    const cloud = Object.assign(new Error("wrapper"), {
      status: 401, url: "https://api.deepseek.com/v1/chat/completions",
    });
    expect(requestFailureOwner(local, 401)).toBe("unknown");
    expect(requestFailureOwner(cloud, 401)).toBe("person");
    expect(requestFailureOwner(new Error("no url"), 401)).toBe("unknown");
  });
});

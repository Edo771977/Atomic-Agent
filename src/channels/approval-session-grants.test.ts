import { describe, expect, it } from "vitest";

import { bindChannelSessionGrant, CHANNEL_GRANT_TTL_MS } from "./approval-grant-context.js";
import type { ApprovalRequest } from "../approval/index.js";

import {
  samePostedGrantMessage,
  isPairedGrantOwner,
  sessionGrantLabels,
  sessionGrantOffer,
  sessionGrantScope,
  sessionGrantSummary,
} from "./approval-session-grants.js";
import { sessionGrantFinalText, sessionGrantRows } from "./telegram/approval-grant-buttons.js";

// The one source of the "Allow ... this session" offer that Telegram,
// Discord, Slack and Microsoft Teams share (ATO-2509).

function shellReq(commandShape?: string): ApprovalRequest {
  return {
    approvalId: "abc",
    sessionId: "s-1",
    tool: "os.shell.run",
    category: "shell",
    reason: "run git",
    preview: "git push origin main",
    ...(commandShape !== undefined ? { commandShape } : {}),
  };
}

describe("sessionGrantOffer", () => {
  it("offers the kind and the shape for an ordinary shell command", () => {
    expect(sessionGrantOffer(shellReq("git"))).toEqual({ category: "shell command", shape: "git", shell: true });
  });

  it("offers nothing for a category that is never granted", () => {
    expect(sessionGrantOffer({ ...shellReq("rm"), category: "shell_dangerous" })).toBeNull();
    expect(sessionGrantOffer({ ...shellReq(), tool: "trust.config.write", category: "trust_config" })).toBeNull();
  });
});

describe("sessionGrantLabels", () => {
  it("uses the TUI's words and cuts long labels to 60 characters", () => {
    expect(sessionGrantLabels({ category: "shell command", shape: "git", shell: true })).toEqual({
      category: "Allow shell command this session",
      shape: "Allow all git this session",
    });
    const long = sessionGrantLabels({ shape: "x".repeat(200), shell: true }).shape!;
    expect(long).toHaveLength(60);
    expect(long.endsWith(" this session")).toBe(true);
    expect(sessionGrantLabels(null)).toEqual({});
  });
});

describe("sessionGrantScope and sessionGrantSummary", () => {
  it("maps a click to its scope only when that grant was offered", () => {
    const offer = { category: "shell command", shell: true };
    expect(sessionGrantScope("s", offer)).toBe("category");
    expect(sessionGrantScope("a", offer)).toBeNull();
    expect(sessionGrantScope("s", undefined)).toBeNull();
  });

  it("notes that risky commands still ask after a shell grant", () => {
    expect(sessionGrantSummary("shape", { shape: "git", shell: true })).toBe(
      "all git commands (risky commands still ask)",
    );
    expect(sessionGrantSummary("category", { category: "web request to example.com", shell: false })).toBe(
      "web request to example.com",
    );
  });
});

describe("Telegram keeps its wire form on the shared source", () => {
  it("builds the same rows and final text as before the move", () => {
    const offer = sessionGrantOffer(shellReq("git"));
    expect(sessionGrantRows("appr:", "abc", offer)).toEqual([
      [{ text: "Allow shell command this session", callback_data: "appr:abc:s" }],
      [{ text: "Allow all git this session", callback_data: "appr:abc:a" }],
    ]);
    expect(sessionGrantFinalText("category", offer!)).toBe(
      "✅ approved · allowed this session: shell command (risky commands still ask)",
    );
  });
});

describe("posted message binding", () => {
  it.each([
    ["room", "msg", "room", "msg", true],
    ["room", "msg", "other", "msg", false],
    ["room", "msg", "room", "other", false],
    ["room", null, "room", undefined, false],
    ["room", "", "room", "", false],
  ] as const)("checks exact, nonempty room and message identifiers", (room, message, actualRoom, actualMessage, expected) => {
    expect(samePostedGrantMessage(room, message, actualRoom, actualMessage)).toBe(expected);
  });
});

it.each([
  ["operator-b", true], ["observer", false], ["", false], [undefined, false],
] as const)("checks the actor against the paired role list", (actor, expected) => {
  expect(isPairedGrantOwner(["operator-a", "operator-b"], actor)).toBe(expected);
});

describe("host grant context (static records)", () => {
  function fixture() {
    const request = shellReq();
    const flags = { routed: true, allowed: true, pending: true, birth: "birth-a", time: 100 };
    const runtime = {
      sessionStore: { load: () => ({ id: request.sessionId, birthId: flags.birth }) },
      channelSendRefusal: () => flags.allowed ? null : "withheld",
    };
    const gate = { pendingRequest: () => request, capturePendingGrantContext: () => () => flags.pending };
    const capture = bindChannelSessionGrant(runtime, gate, request.sessionId, () => flags.routed, () => flags.time);
    return { flags, request, capture };
  }
  it.each(["routed", "allowed", "pending"] as const)("retires on loss of %s", key => {
    const { flags, request, capture } = fixture();
    const current = capture(request)!;
    expect(current()).toBe(true);
    flags[key] = false;
    expect(current()).toBe(false);
    flags[key] = true;
    expect(current()).toBe(false);
  });
  it("binds the gate object, birth and session", () => {
    const { flags, request, capture } = fixture();
    expect(capture({ ...request })).toBeNull();
    expect(capture({ ...request, sessionId: "other" })).toBeNull();
    const current = capture(request)!;
    flags.birth = "birth-b";
    expect(current()).toBe(false);
  });
  it("uses the same deadline through settlement", () => {
    const { flags, request, capture } = fixture();
    const current = capture(request)!;
    flags.time += CHANNEL_GRANT_TTL_MS - 1;
    expect(current()).toBe(true);
    flags.time++;
    expect(current()).toBe(false);
  });
});

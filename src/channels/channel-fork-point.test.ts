import { expect, it } from "vitest";
import { createEmptySessionState, type SessionState } from "../session/session-state.js";
import { forkOwnerDm, parseForkPoint } from "./channel-fork.js";

it.each([
  ["", 3], ["1", 1], [" 2 ", 2], ["3", 3], ["0", null], ["4", null],
  ["1.5", null], ["-1", null], ["9007199254740993", null], ["text", null],
] as const)("selects only a valid one-based question", (input, expected) => {
  expect(parseForkPoint(input, 3)).toBe(expected);
});

it("cuts the selected answer in the visible snapshot and gives it a new birth", () => {
  const source = createEmptySessionState({ id: "s1", workingDir: "fixture", metadata: {
    telegramChannel: true, telegramChat: { id: 11, type: "private" }, title: "Later title",
    providerReadTaint: { allowedEgress: ["channels"] },
  } });
  source.status = "completed";
  source.turns = [
    { kind: "user", text: "First", at: 1 }, { kind: "assistant_reply", text: "Answer", at: 2 },
    { kind: "user", text: "Next", at: 3 },
  ];
  source.knownFacts = [{ text: "Later fact" }];
  const runtime = {
    sessionStore: { forkVisibleSession: (_id: string, prepare: (s: SessionState) => SessionState | null) => prepare(source) },
    turnController: { isBusy: () => false }, offlineMode: { isEnabled: () => false }, channelSendRefusal: () => null,
  } as unknown as Parameters<typeof forkOwnerDm>[0];
  const dm = { id: 11, birthId: source.birthId! };
  const copy = forkOwnerDm(runtime, source.id, dm, "1");
  expect(copy?.turns).toEqual(source.turns.slice(0, 2));
  expect(copy?.knownFacts).toEqual([]);
  expect(copy?.metadata.title).toBe("First (fork)");
  expect(copy?.metadata.providerReadTaint).toEqual(source.metadata.providerReadTaint);
  expect(copy?.birthId).not.toBe(source.birthId);
  source.incognito = { since: 1, owner: "fixture" };
  expect(forkOwnerDm(runtime, source.id, dm, "1")).toBeNull();
});

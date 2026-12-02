import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChatSessionMap } from "../chat-session-map.js";
import { createEmptySessionState, type SessionState } from "../../session/session-state.js";
import { expect, it } from "vitest";
import { acquireOrCreateSession, refOf, type SlackInboundContext } from "./slack-inbound-handler.js";
import { readSlackDmOrigin, slackDmPointerKey } from "./slack-dm-origin.js";

const address = { team: "T1", bot: "B1", owner: "U1", channel: "D1" };
it("round-trips the top-level DM and an actual thread after serialization", () => {
  for (const origin of [address, { ...address, threadTs: "12.4" }]) {
    const key = slackDmPointerKey(origin);
    expect(readSlackDmOrigin(JSON.parse(JSON.stringify(key)))).toEqual(origin);
  }
  expect(readSlackDmOrigin("dm:D1")).toBeNull();
});
it("separates owners, installations and threads", () => {
  const keys = [address, { ...address, team: "T2" }, { ...address, bot: "B2" },
    { ...address, owner: "U2" }, { ...address, threadTs: "12.4" }].map(slackDmPointerKey);
  expect(new Set(keys).size).toBe(5);
});
it("keeps top-level DMs together when replies are sent top-level", () => {
  const event = { type: "message", channel: "D1", user: "U1", ts: "12.4" };
  const top = refOf(event, true, false, address);
  const next = refOf({ ...event, ts: "13.5" }, true, false, address);
  const explicitThread = refOf({ ...event, thread_ts: event.ts }, true, false, address);
  expect(top.target.threadTs).toBeUndefined();
  expect(next.key).toBe(top.key);
  expect(top.key).toBe(slackDmPointerKey(address));
  expect(explicitThread.key).not.toBe(top.key);
});

it("restores the same birth and inbound address across pointer readers", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-slack-address-"));
  try {
    const file = join(dir, "pointers.json");
    const states = new Map<string, SessionState>();
    const ctx = {
      sessions: new ChatSessionMap(file),
      logger: { warn() {} },
      runtime: {
        sessionStore: { load: (id: string) => states.get(id) },
        createSession: ({ metadata }: { metadata: Record<string, unknown> }) => {
          const state = createEmptySessionState({ id: String(states.size + 1), workingDir: dir, metadata });
          states.set(state.id, state);
          return state;
        },
      },
    };
    const source = refOf({ type: "message", channel: "D1", user: "U1", ts: "12.4" }, true, true, address);
    ctx.sessions.setCurrent("dm:D1", "mixed-legacy", "DM");
    const first = acquireOrCreateSession(source, ctx as unknown as SlackInboundContext);
    const restarted = { ...ctx, sessions: new ChatSessionMap(file) };
    expect(restarted.sessions.get(source.key)).toMatchObject({ current: first.id, dmBirthId: first.birthId });
    const reply = refOf({ type: "message", channel: "D1", user: "U1", ts: "13.5", thread_ts: source.target.threadTs! }, true, true, address);
    const other = refOf({ type: "message", channel: "D1", user: "U1", ts: "14.6" }, true, true, address);
    expect(acquireOrCreateSession(reply, restarted as unknown as SlackInboundContext)).toBe(first);
    expect(acquireOrCreateSession(other, restarted as unknown as SlackInboundContext).id).not.toBe(first.id);
    expect(restarted.sessions.get("dm:D1").current).toBe("mixed-legacy");
    expect(first.metadata.slackChat).toEqual({ channel: "D1", threadTs: "12.4", label: "DM" });
    restarted.sessions.setCurrent(source.key, first.id, "DM");
    expect(acquireOrCreateSession(source, restarted as unknown as SlackInboundContext).id).not.toBe(first.id);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("keeps a DM on an unidentified connection out of persisted verified addresses", () => {
  const event = { type: "message", channel: "D1", user: "U1", ts: "12.4" };
  const key = refOf(event, true, true, { team: null, bot: "B1", connectionId: "connection-1" }).key;
  expect(readSlackDmOrigin(key)).toBeNull();
  expect(refOf(event, true, true, { team: null, bot: "B1", connectionId: "connection-2" }).key).not.toBe(key);
  expect(refOf({ ...event, thread_ts: "12.4" }, true, true, { team: null, bot: "B1", connectionId: "connection-1" }).key).toBe(key);
});

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionStore } from "../session/session-store.js";
import { createEmptySessionState } from "../session/session-state.js";
import { loadResumeSession } from "./run-resume-session.js";
import { parseRunArgs } from "./run-agent.js";
import { resolveRunModel } from "./run-model-pin.js";

let dir: string;
let store: SessionStore;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "headless-resume-")); store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); store.close(); rmSync(dir, { recursive: true, force: true }); });

it.each(["private", "hidden", "withheld", "internal", "subagent", "incognito"])("refuses %s resume before loading a transcript", (flag) => {
  const state = createEmptySessionState({ id: "private-chat", workingDir: dir,
    ...(flag === "incognito" ? { incognito: store.newIncognitoMark() } : { metadata: { [flag]: true } }) });
  store.save(state);
  const load = vi.spyOn(store, "load");
  expect(loadResumeSession(store, state.id, dir)).toHaveProperty("error");
  expect(load).not.toHaveBeenCalled();
});

it("refuses a live owner's chat without stealing its mark", () => {
  const state = createEmptySessionState({ id: "busy-chat", workingDir: dir });
  store.save(state); store.beginTurn(state.id);
  const other = new SessionStore({ dbFile: join(dir, "sessions.sqlite"), turnOwnerProbe: {
    pid: process.pid + 1, host: process.platform, hostUptime: () => undefined,
    isAlive: () => true, processStartOf: () => null,
  } });
  try { expect(loadResumeSession(other, state.id, dir)).toHaveProperty("error"); }
  finally { other.close(); }
  expect(store.liveTurnElsewhere(state.id)).toBe(true);
});

it("claims an idle chat atomically and refuses another live owner on a separate connection", () => {
  const state = createEmptySessionState({ id: "claim-chat", workingDir: dir }); store.save(state);
  expect(store.claimHeadlessResume(state.id)).toBe("claimed");
  const other = new SessionStore({ dbFile: join(dir, "sessions.sqlite"), turnOwnerProbe: {
    pid: process.pid + 1, host: process.platform, hostUptime: () => undefined,
    isAlive: () => true, processStartOf: () => null,
  } });
  try { expect(other.claimHeadlessResume(state.id)).toBe("busy"); }
  finally { other.close(); store.releaseTurn(state.id, { status: "pending" }); }
});

it("a marked child cannot resume another chat even with a direct helper call", () => {
  const state = createEmptySessionState({ id: "foreign-chat", workingDir: dir }); store.save(state);
  vi.stubEnv("ATOMIC_AGENT_TOOL_CHILD", "1");
  expect(loadResumeSession(store, state.id, dir)).toHaveProperty("error");
});

it("refuses ambiguous resume aliases instead of choosing one silently", () => {
  expect(parseRunArgs(["--session", "one", "--resume", "two"])).toHaveProperty("error");
});

it("preserves perTurnModelRefusal validation for padded model ids", () => {
  const llm = { activeTextProvider: "codex", providers: [{ id: "codex", kind: "subscription-cli" as const, subscriptionCli: { cli: "codex" as const }, defaultChatModel: "gpt-5" }] };
  expect(resolveRunModel(" gpt-5 ", llm)).toHaveProperty("error");
});

import { afterEach, expect, it, vi } from "vitest";
import { createGoalState } from "../agent/goal/index.js";
import { startTestHarness, type Harness } from "./test-harness.js";

let h: Harness | undefined;
afterEach(async () => { vi.restoreAllMocks(); await h?.cleanup(); h = undefined; });

it("refuses restore when the folder becomes withheld while acquiring the turn controller", async () => {
  h = await startTestHarness({ apiKey: "owner", host: "0.0.0.0" });
  const session = h.runtime.createSession();
  h.runtime.sessionStore.setSessionTrashed(session.id, true, 1_000);
  const birthId = h.runtime.sessionStore.load(session.id)?.birthId;
  let restricted = false;
  vi.spyOn(h.runtime, "serveRefusal").mockImplementation(() => restricted ? "restricted" : null);
  const controller = h.runtime.turnController;
  const enqueue = controller.enqueue.bind(controller);
  const acquired = vi.spyOn(controller, "enqueue").mockImplementation(submission => {
    restricted = true;
    return enqueue(submission);
  });
  const setter = vi.spyOn(h.runtime.sessionStore, "setSessionTrashed");

  const response = await fetch(`${h.baseUrl}/api/sessions/${session.id}/trashed`, {
    method: "POST",
    headers: { authorization: "Bearer owner", "content-type": "application/json" },
    body: JSON.stringify({ trashed: false }),
  });
  const body = await response.json();

  expect(acquired).toHaveBeenCalledOnce();
  expect(response.status).toBe(403);
  expect(body).toMatchObject({ error: { code: "folder_restricted" } });
  expect(setter).not.toHaveBeenCalled();
  expect(h.runtime.sessionStore.load(session.id)?.metadata?.trashed).toBe(true);
  expect(h.runtime.sessionStore.load(session.id)?.birthId).toBe(birthId);
});

it.each([false, true])("carries Trash flags on a withheld list row without revealing content, trashed=%s", async trashed => {
  h = await startTestHarness({ apiKey: "owner", host: "0.0.0.0" });
  const session = h.runtime.createSession({ metadata: {
    title: "PrivateTitleSentinel",
    goal: createGoalState({ criteria: ["PrivateGoalSentinel"] }, 1),
    nextStep: { text: "PrivateNextStepSentinel", afterTurn: 0, at: 1 },
    archived: true,
  } });
  h.runtime.sessionStore.setSessionTrashed(session.id, true, 1_000);
  if (!trashed) h.runtime.sessionStore.setSessionTrashed(session.id, false, 2_000);
  vi.spyOn(h.runtime, "serveRefusal").mockReturnValue("restricted");

  const response = await fetch(`${h.baseUrl}/api/sessions`, { headers: { authorization: "Bearer owner" } });
  const body = await response.json() as { sessions: Array<Record<string, unknown>> };

  expect(response.status).toBe(200);
  expect(body.sessions.find(row => row.id === session.id)).toMatchObject({
    restricted: true,
    archived: true,
    trashed,
    trashedAt: trashed ? 1_000 : null,
    title: null,
    goal: null,
    nextStep: null,
  });
  expect(JSON.stringify(body)).not.toContain("Sentinel");
});

import { afterEach, expect, it, vi } from "vitest";
import { hashHttpToken } from "./http-token-store.js";
import { startTestHarness, type Harness } from "./test-harness.js";

let h: Harness | undefined;
afterEach(async () => { vi.restoreAllMocks(); await h?.cleanup(); h = undefined; });
async function call(id: string, token = "owner", trashed = true) {
  const response = await fetch(`${h!.baseUrl}/api/sessions/${id}/trashed`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ trashed }),
  });
  return { status: response.status, body: await response.json() };
}

it.each(["viewer", "member", "operator", "admin"] as const)("requires admin for Trash: %s", async (role) => {
  h = await startTestHarness({ apiKey: "owner", namedTokens: () => [{ name: "fixture", role, sha256: hashHttpToken("named"), createdAt: "" }] });
  const session = h.runtime.createSession();
  expect((await call(session.id, "named")).status).toBe(role === "admin" ? 200 : 403);
});

it.each(["private", "hidden", "withheld", "internal", "subagent", "incognito"])("hides %s like an unknown chat before transcript load", async (flag) => {
  h = await startTestHarness({ apiKey: "owner" });
  const session = h.runtime.createSession({ incognito: flag === "incognito" });
  if (flag !== "incognito") h.runtime.sessionStore.save({ ...session, metadata: { [flag]: true } });
  const load = vi.spyOn(h.runtime.sessionStore, "load");
  const hidden = await call(session.id);
  expect(hidden).toEqual(await call("unknown"));
  expect(hidden).toEqual({ status: 404, body: { error: expect.objectContaining({ message: "session not found" }) } });
  expect(load).not.toHaveBeenCalled();
});

it("refuses a busy turn and performs the mutation inside the turn controller", async () => {
  h = await startTestHarness({ apiKey: "owner" });
  const session = h.runtime.createSession();
  let release!: () => void;
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => { entered = resolve; });
  const busy = h.runtime.turnController.enqueue({ sessionId: session.id, origin: "cli", run: async () => { entered(); await new Promise<void>((resolve) => { release = resolve; }); } });
  await ready;
  try { expect((await call(session.id)).status).toBe(409); }
  finally { release(); await busy; }
  const store = h.runtime.sessionStore;
  const original = store.setSessionTrashed.bind(store);
  const setter = vi.spyOn(store, "setSessionTrashed").mockImplementation((...args) => {
    expect(h!.runtime.turnController.isBusy(session.id)).toBe(true);
    return original(...args);
  });
  expect((await call(session.id)).status).toBe(200);
  expect(setter).toHaveBeenCalledOnce();
});

it("returns 409 when a live owner is discovered inside the store write lock", async () => {
  h = await startTestHarness({ apiKey: "owner" });
  const session = h.runtime.createSession();
  const store = h.runtime.sessionStore;
  let checks = 0;
  vi.spyOn(store, "liveTurnElsewhere").mockImplementation(() => ++checks >= 3);
  expect((await call(session.id)).status).toBe(409);
  expect(checks).toBe(3);
  expect(store.load(session.id)?.metadata?.trashed).toBeUndefined();
});

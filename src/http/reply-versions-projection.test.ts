import { Readable } from "node:stream";
import { expect, it, vi } from "vitest";
import { createReplyVersionsHandler, lockedReplyEdit } from "./route-reply-versions.js";
import type { HandlerContext } from "./request-context.js";
import { TurnController } from "../runtime/turn-controller.js";
import { HTTP_ROLES, roleHasScope, ROUTE_SCOPES } from "./http-scopes.js";
import { buildRouteTable } from "./route-table.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionStore } from "../session/session-store.js";
import { createEmptySessionState } from "../session/session-state.js";
import { createRollbackLastTurnHandler } from "./route-rollback-last-turn.js";

it("registers both read lists and both admin mutations", () => {
  for (const [method, suffix, scope] of [["GET", "previous-replies", "read"], ["GET", "message-versions", "read"],
    ["POST", "restore-previous-reply", "admin"], ["POST", "switch-version", "admin"]] as const) {
    const path = `/api/sessions/{id}/${suffix}`;
    expect(buildRouteTable().some(route => route.method === method && route.path === path)).toBe(true);
    expect(ROUTE_SCOPES[`${method} ${path}`]).toBe(scope);
    for (const role of HTTP_ROLES) expect(roleHasScope(role, scope)).toBe(scope === "read" || role === "admin");
  }
});

it("projects bounded visible text without reasoning or storage metadata", async () => {
  const versions = [{ ref: "ref", anchor: "storage-anchor", prompt: "question", answer: "a".repeat(9000), reasoning: "internal reasoning",
    askedAt: 1, answeredAt: 2, keptAt: 3 }];
  const ctx = { params: { id: "fixture" }, runtime: { sessionStore: { listReplyVersions: () => ({ revision: "rev", versions }) } } } as unknown as HandlerContext;
  const res = { writeHead: vi.fn(), end: vi.fn() };
  await createReplyVersionsHandler("list")(Readable.from([]) as never, res as never, ctx);
  const serialized = res.end.mock.calls[0]![0] as string;
  expect(serialized).not.toContain("storage-anchor");
  expect(serialized).not.toContain("internal reasoning");
  expect(Buffer.byteLength(JSON.parse(serialized).versions[0].answer)).toBeLessThanOrEqual(4096);
});

it("refuses an already queued edit before storage access", async () => {
  const turnController = new TurnController();
  const running = turnController.enqueue({ sessionId: "fixture", origin: "http", run: async () => {} });
  const editReplyVersions = vi.fn();
  const ctx = { runtime: { turnController, sessionStore: { editReplyVersions } } } as unknown as HandlerContext;
  expect(await lockedReplyEdit(ctx, "fixture", { kind: "restore", revision: "rev", ref: "ref" })).toEqual({ ok: false, code: "turn_in_progress" });
  expect(editReplyVersions).not.toHaveBeenCalled();
  await running;
});

it("lists, restores and checks visibility again after body consumption with real temporary storage", async () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-http-unit-"));
  const sessionStore = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const state = createEmptySessionState({ id: "ordinary", workingDir: dir });
    state.turns = [{ kind: "user", text: "question", at: 1 }, { kind: "assistant_reply", text: "fixture answer", at: 2 }];
    sessionStore.save(state);
    let authorized = true;
    const runtime = { sessionStore, turnController: new TurnController(), cancelSessionCompaction: vi.fn(), serveRefusal: () => "withheld" };
    const ctx = { params: { id: state.id }, caller: { role: "admin" }, stillAuthorized: () => authorized, runtime } as unknown as HandlerContext;
    const invoke = async (handler: ReturnType<typeof createReplyVersionsHandler>, input: Readable, context = ctx) => {
      const res = { writeHead: vi.fn(), end: vi.fn() };
      await handler(input as never, res as never, context);
      return { status: res.writeHead.mock.calls[0]![0], body: JSON.parse(res.end.mock.calls[0]![0]) };
    };
    expect((await invoke(createRollbackLastTurnHandler(), Readable.from(["{}"]))).status).toBe(200);
    const list = createReplyVersionsHandler("list");
    const restore = createReplyVersionsHandler("restore");
    const listed = await invoke(list, Readable.from([]));
    expect(listed.body.versions[0].answer).toBe("fixture answer");
    const body = JSON.stringify({ ref: listed.body.versions[0].ref, revision: listed.body.revision });
    expect((await invoke(list, Readable.from([]), { ...ctx, networkServe: true })).status).toBe(404);
    async function* revoked() { authorized = false; yield body; }
    expect((await invoke(restore, Readable.from(revoked()))).status).toBe(404);
    expect(sessionStore.load(state.id)?.turns).toEqual([]);
    authorized = true;
    expect((await invoke(restore, Readable.from([body]))).body).toEqual({ id: state.id, restored: true });
    expect(sessionStore.load(state.id)?.turns).toEqual(state.turns);
  } finally { sessionStore.close(); rmSync(dir, { recursive: true, force: true }); }
});

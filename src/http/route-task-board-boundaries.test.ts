import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskStore, withTaskBoardAttempt } from "../tasks/index.js";
import { expect, it, vi } from "vitest";
import { buildRouteTable } from "./route-table.js";
import { scopeForRoute } from "./http-scopes.js";
import { HTTP_LAUNCH_ROUTES } from "./http-launch-binding.js";
import { createTaskBoardDependenciesHandler, createTaskBoardHandler, createUpdateTaskBoardCardHandler } from "./route-task-board.js";

function response() {
  const writeHead = vi.fn();
  const end = vi.fn();
  return {writeHead, end, asResponse: {writeHead,end} as never};
}
const deniedConfig = () => { throw new Error("config must not be read"); };

it("requires owner for the global board and admin for a scoped card write", () => {
  expect(scopeForRoute("GET", "/api/task-board")).toBe("owner");
  expect(scopeForRoute("POST", "/api/tasks/{id}/board")).toBe("admin");
  expect(HTTP_LAUNCH_ROUTES).toHaveLength(6);
  expect(HTTP_LAUNCH_ROUTES).not.toContain("GET /api/task-board");
});

it.each([
  {apiKey:null,caller:undefined}, {apiKey:"fixture",caller:{role:"admin"}},
  {apiKey:"fixture",caller:{role:"owner",launch:true}},
])("denies non-owner global board enumeration before consulting the runtime", async ({apiKey,caller}) => {
  const config = vi.fn(deniedConfig);
  const out = response();
  await createTaskBoardHandler()({url:"/api/task-board"} as never,out.asResponse,
    {apiKey,caller,runtime:{get config(){return config();}}} as never);
  expect(out.writeHead).toHaveBeenCalledWith(403,expect.any(Object));
  expect(config).not.toHaveBeenCalled();
});

it("refuses a board edit below admin before reading the HTTP body or task", async () => {
  const config = vi.fn(deniedConfig);
  const readBody = vi.fn();
  const req = bodyRequest({}, readBody);
  const out = response();
  await createUpdateTaskBoardCardHandler()(req as never,out.asResponse,
    {apiKey:"fixture",caller:{role:"member"},params:{id:"t"},runtime:{get config(){return config();}}} as never);
  expect(out.writeHead).toHaveBeenCalledWith(403,expect.any(Object));
  expect(config).not.toHaveBeenCalled();
  expect(readBody).not.toHaveBeenCalled();
});

function bodyRequest(value: unknown, onRead = () => {}) {
  return {
    async *[Symbol.asyncIterator]() {
      onRead();
      yield Buffer.from(JSON.stringify(value));
    },
  };
}

it.each(["revocation", "new birth"] as const)("rechecks named admin authority after reading the body (%s)", async change => {
  const dir = mkdtempSync(join(tmpdir(), "board-http-scope-"));
  let birthId = "birth-A";
  let authorized = true;
  const store = new TaskStore({dbFile:join(dir,"tasks.sqlite"),
    boardSessionIdentity:() => ({birthId,incognito:false})});
  try {
    const task = store.create({sessionId:"s",userMessage:"fixture",origin:"http",maxAttempts:1},1);
    const runtime = {config:{tasks:{enabled:true}},taskStore:store,sessionStore:{load:() => ({id:"s"})}};
    const context = {apiKey:"fixture",caller:{role:"admin"},stillAuthorized:() => authorized,
      params:{id:task.id},runtime};
    const out = response();
    const req = bodyRequest({lane:"done", note:"passive fixture"}, () => {
      if (change === "revocation") authorized = false;
      else birthId = "birth-B";
    });
    await createUpdateTaskBoardCardHandler()(req as never,out.asResponse,context as never);
    expect(out.writeHead).toHaveBeenCalledWith(change === "revocation" ? 403 : 404, expect.any(Object));
    expect(store.boardCards()[0]).toMatchObject({lane:"todo",note:null,task:{status:"pending"}});

    authorized = true;
    const valid = response();
    await createUpdateTaskBoardCardHandler()(bodyRequest({lane:"done",assignee:"reviewer"}) as never,valid.asResponse,context as never);
    expect(valid.writeHead).toHaveBeenCalledWith(200,expect.any(Object));
    expect(store.boardCards()[0]).toMatchObject({lane:"done",assignee:"reviewer",task:{status:"pending"}});
  } finally { store.close(); rmSync(dir,{recursive:true,force:true}); }
});

it("does not load board metadata for a network-withheld task or put it in lane counts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "board-http-egress-"));
  const getIdentity = vi.fn(() => ({birthId:"birth",incognito:false}));
  const store = new TaskStore({dbFile:join(dir,"tasks.sqlite"), boardSessionIdentity:getIdentity});
  try {
    const create = (sessionId: string) => store.create({sessionId,userMessage:"fixture",origin:"http",maxAttempts:1},1);
    const visible = create("visible"), hidden = create("hidden");
    store.updateBoardCard(visible.id,{lane:"review",note:"visible fixture"},2);
    store.updateBoardCard(hidden.id,{lane:"done",note:"withheld fixture"},2);
    getIdentity.mockClear();
    const out = response();
    const runtime = {config:{tasks:{enabled:true}}, taskStore:store,
      serveRefusal: (sessionId: string) => sessionId === "hidden" ? "folder policy" : null};
    const context = {apiKey:"fixture",caller:{role:"owner"},networkServe:true,params:{},runtime};
    await createTaskBoardHandler()({url:"/api/task-board"} as never,out.asResponse,context as never);
    expect(out.writeHead).toHaveBeenCalledWith(200,expect.any(Object));
    expect(getIdentity).toHaveBeenCalledExactlyOnceWith("visible");
    expect(JSON.parse(out.end.mock.calls[0]![0])).toMatchObject({
      cards:[{task:{id:visible.id},lane:"review",note:"visible fixture"}],
      counts:{todo:0,doing:0,review:1,blocked:0,done:0},
    });
    expect(out.end.mock.calls[0]![0]).not.toContain("withheld fixture");
  } finally { store.close(); rmSync(dir,{recursive:true,force:true}); }
});

it("lets only an authorized card reader fetch a bounded, plain-text thread", async () => {
  const pattern = "/api/tasks/{id}/board/comments";
  const handler = buildRouteTable().find(route => route.method === "GET" && route.path === pattern)?.handler;
  expect(handler).toBeDefined();
  expect(scopeForRoute("GET", pattern)).toBe("admin");
  expect(HTTP_LAUNCH_ROUTES).not.toContain(`GET ${pattern}`);
  const dir = mkdtempSync(join(tmpdir(), "board-http-comments-"));
  const file = join(dir, "tasks.sqlite");
  let birthId = "birth-A";
  let incognito = false;
  let changeBirthDuringRead = false;
  const boardSessionIdentity = vi.fn(() => {
    const snapshot = { birthId, incognito };
    if (changeBirthDuringRead) birthId = "birth-B";
    return snapshot;
  });
  const opts = { dbFile: file, boardSessionIdentity };
  let store = new TaskStore({ ...opts, boardAttemptsEnabled: true });
  try {
    const task = store.create({ sessionId: "chat", userMessage: "fixture", origin: "http", maxAttempts: 1 });
    const running = store.markRunning(task.id)!;
    const attempt = store.createBoardAttempt(running, "chat", birthId, new AbortController().signal);
    expect(attempt).toBeDefined();
    await withTaskBoardAttempt(attempt, "chat", birthId, async () => {
      for (let i = 0; i < 51; i++) {
        expect(store.applyBoardAction(attempt!, { kind: "comment", text: `note ${i}` })).not.toBeNull();
      }
      expect(store.applyBoardAction(attempt!, { kind: "review", text: "<b>Check this</b>" })).not.toBeNull();
    });
    store.markCompleted(task.id);
    store.close();
    store = new TaskStore(opts);
    const runtime = {
      config: { tasks: { enabled: true } }, taskStore: store,
      sessionStore: { load: () => ({ id: "chat" }) }, serveRefusal: (): string | null => null,
    };
    const owner = { apiKey: "fixture", caller: { role: "owner" }, params: { id: task.id }, runtime };
    const admin = { ...owner, caller: { role: "admin" }, stillAuthorized: () => true };
    const read = async (ctx: {
      apiKey: string;
      caller: { role: string; launch?: boolean };
      params: { id: string };
      runtime: typeof runtime;
      stillAuthorized?: () => boolean;
      networkServe?: boolean;
    } = owner, query = "") => {
      const out = response();
      await handler!({ url: `/api/tasks/${task.id}/board/comments${query}` } as never, out.asResponse, ctx as never);
      const [status, headers] = out.writeHead.mock.calls[0]!;
      return { status, headers, body: JSON.parse(out.end.mock.calls[0]![0]) };
    };

    const notes = await read(owner, "?limit=500");
    expect(notes.status).toBe(200);
    expect(notes.headers).toMatchObject({ "cache-control": "no-store" });
    expect(notes.body.comments).toHaveLength(50);
    expect(notes.body.comments[0]).toMatchObject({ kind: "review", author: "agent", text: "<b>Check this</b>" });
    expect(notes.body.comments[49]).toMatchObject({ text: "note 2" });
    expect((await read(admin, "?limit=2")).body.comments).toHaveLength(2);
    expect((await read(owner, "?limit=0")).status).toBe(400);
    expect((await read({ ...admin, stillAuthorized: () => false })).status).toBe(403);
    expect((await read({ ...owner, caller: { role: "viewer" } })).status).toBe(403);
    expect((await read({ ...owner, caller: { role: "owner", launch: true } })).status).toBe(403);
    boardSessionIdentity.mockClear();
    expect((await read({ ...owner, networkServe: true, runtime: { ...runtime, serveRefusal: () => "withheld" } })).status).toBe(404);
    expect(boardSessionIdentity).not.toHaveBeenCalled();

    changeBirthDuringRead = true;
    expect((await read(owner)).status).toBe(404);
    changeBirthDuringRead = false;
    birthId = "birth-A";
    incognito = true;
    expect((await read(owner)).status).toBe(404);
    incognito = false;
    birthId = "birth-B";
    expect((await read(owner)).body.comments).toEqual([]);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("keeps an unbound card outside dependency scope without consulting any default folder", async () => {
  const pattern = "/api/tasks/{id}/board/dependencies";
  expect(scopeForRoute("GET", pattern)).toBe("admin");
  expect(HTTP_LAUNCH_ROUTES).not.toContain(`GET ${pattern}`);
  const dir = mkdtempSync(join(tmpdir(), "board-http-unbound-"));
  const boardSessionIdentity = vi.fn(() => ({ birthId: "birth", incognito: false }));
  const store = new TaskStore({ dbFile: join(dir, "tasks.sqlite"), boardSessionIdentity });
  try {
    const task = store.create({ userMessage: "fixture", origin: "http", maxAttempts: 1 });
    const ctx = {
      apiKey: "fixture", caller: { role: "owner" }, params: { id: task.id },
      runtime: { config: { tasks: { enabled: true } }, taskStore: store },
    };
    const read = response();
    await createTaskBoardDependenciesHandler()({} as never, read.asResponse, ctx as never);
    expect(read.writeHead).toHaveBeenCalledWith(404, expect.any(Object));
    const patch = response();
    await createUpdateTaskBoardCardHandler()(bodyRequest({ dependsOn: [] }) as never, patch.asResponse, ctx as never);
    expect(patch.writeHead).toHaveBeenCalledWith(404, expect.any(Object));
    expect(boardSessionIdentity).not.toHaveBeenCalled();
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("lets scoped administrators edit and read dependencies without changing the queue status", async () => {
  const dir = mkdtempSync(join(tmpdir(), "board-http-dependencies-"));
  const store = new TaskStore({ dbFile: join(dir, "tasks.sqlite"),
    boardSessionIdentity: () => ({ birthId: "birth", incognito: false }) });
  try {
    const create = (sessionId: string) => store.create({
      sessionId, userMessage: "fixture", origin: "http", maxAttempts: 1,
    });
    const first = create("chat");
    const next = create("chat");
    const foreign = create("foreign");
    const context = {
      apiKey: "fixture", caller: { role: "admin" }, stillAuthorized: () => true,
      params: { id: next.id },
      runtime: { config: { tasks: { enabled: true } }, taskStore: store, sessionStore: { load: () => ({}) } },
    };
    const edit = async (value: string[]) => {
      const out = response();
      await createUpdateTaskBoardCardHandler()(bodyRequest({ dependsOn: value }) as never, out.asResponse, context as never);
      return out;
    };
    const read = async (ctx = context) => {
      const out = response();
      await createTaskBoardDependenciesHandler()({} as never, out.asResponse, ctx as never);
      return out;
    };
    expect((await edit([first.id])).writeHead).toHaveBeenCalledWith(200, expect.any(Object));
    expect((await edit([foreign.id])).writeHead).toHaveBeenCalledWith(400, expect.any(Object));
    expect((await read({ ...context, stillAuthorized: () => false })).writeHead)
      .toHaveBeenCalledWith(403, expect.any(Object));
    expect(JSON.parse((await read()).end.mock.calls[0]![0])).toEqual({ dependsOn: [first.id], waiting: true });
    expect(store.get(next.id)?.status).toBe("pending");
    expect(store.markRunning(next.id)).toBeNull();
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("accepts a bounded human comment on the authorized card and derives its author on the host", async () => {
  const pattern = "/api/tasks/{id}/board/comments";
  const append = buildRouteTable().find(route => route.method === "POST" && route.path === pattern)?.handler;
  expect(append).toBeDefined();
  expect(scopeForRoute("POST", pattern)).toBe("admin");
  expect(HTTP_LAUNCH_ROUTES).not.toContain(`POST ${pattern}`);
  const dir = mkdtempSync(join(tmpdir(), "board-http-human-comment-"));
  let birthId = "birth-A";
  let authorized = true;
  const store = new TaskStore({
    dbFile: join(dir, "tasks.sqlite"), boardCommentsEnabled: true,
    boardSessionIdentity: () => ({ birthId, incognito: false }),
  });
  try {
    const task = store.create({ sessionId: "chat", userMessage: "fixture", origin: "http", maxAttempts: 1 });
    const ctx = {
      apiKey: "fixture", caller: { role: "admin" }, stillAuthorized: () => authorized,
      params: { id: task.id },
      runtime: { config: { tasks: { enabled: true } }, taskStore: store, sessionStore: { load: () => ({}) } },
    };
    const post = async (value: unknown, onRead?: () => void, context = ctx) => {
      const out = response();
      await append!(bodyRequest(value, onRead) as never, out.asResponse, context as never);
      return out;
    };
    const readBody = vi.fn();
    const denied = await post({ text: "hidden" }, readBody, { ...ctx, caller: { role: "member" } });
    expect(denied.writeHead).toHaveBeenCalledWith(403, expect.any(Object));
    expect(readBody).not.toHaveBeenCalled();
    const comment = await post({ text: "  <b>Reviewed</b>  " });
    expect(comment.writeHead).toHaveBeenCalledWith(201, expect.objectContaining({ "cache-control": "no-store" }));
    expect(JSON.parse(comment.end.mock.calls[0]![0])).toMatchObject({
      author: "person", kind: "comment", text: "<b>Reviewed</b>",
    });
    expect((await post({ text: "x", author: "agent" })).writeHead).toHaveBeenCalledWith(400, expect.any(Object));
    expect((await post({ text: "x".repeat(2001) })).writeHead).toHaveBeenCalledWith(400, expect.any(Object));
    expect((await post({ text: "revoked" }, () => { authorized = false; })).writeHead)
      .toHaveBeenCalledWith(403, expect.any(Object));
    authorized = true;
    expect((await post({ text: "wrong birth" }, () => { birthId = "birth-B"; })).writeHead)
      .toHaveBeenCalledWith(404, expect.any(Object));
    birthId = "birth-A";
    const read = response();
    const get = buildRouteTable().find(route => route.method === "GET" && route.path === pattern)!.handler;
    await get({ url: pattern } as never, read.asResponse, ctx as never);
    expect(JSON.parse(read.end.mock.calls[0]![0]).comments).toEqual([
      expect.objectContaining({ author: "person", kind: "comment", text: "<b>Reviewed</b>" }),
    ]);
    expect(store.get(task.id)?.status).toBe("pending");
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

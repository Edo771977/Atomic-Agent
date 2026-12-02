import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskStore } from "../tasks/index.js";
import { expect, it, vi } from "vitest";
import { scopeForRoute } from "./http-scopes.js";
import { HTTP_LAUNCH_ROUTES } from "./http-launch-binding.js";
import { createTaskBoardHandler, createUpdateTaskBoardCardHandler } from "./route-task-board.js";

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

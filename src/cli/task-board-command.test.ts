import { beforeEach, describe, expect, it, vi } from "vitest";
import { taskBoardCommand, type TaskBoardCommandDeps } from "./task-board-command.js";

const token = "fixture-Bearer-00000000000000000";
const serve = { pid: 13, port: 8787, baseUrl: "http://127.0.0.1:8787", started: false };

function fixture() {
  const write = vi.fn();
  const writeError = vi.fn();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
    cards: [{ task: { id: "card-a" }, lane: "doing", assignee: "review" }],
  }));
  const isOperator = vi.fn(() => true);
  const stateDir = vi.fn(() => "/fixture");
  const cwd = vi.fn(() => "/work");
  const findServe = vi.fn(async () => serve);
  const verifyServe = vi.fn(async () => true);
  const readToken = vi.fn(async (_stdin: boolean) => token);
  const deps: TaskBoardCommandDeps = { write, writeError, fetch, isOperator, stateDir, cwd, findServe, verifyServe, readToken };
  return { deps, write, writeError, fetch, isOperator, stateDir, findServe, verifyServe, readToken };
}

describe("task board CLI over authorized serve", () => {
  let f: ReturnType<typeof fixture>;
  beforeEach(() => { f = fixture(); });

  it.each([
    ["board", ["--json", "--limit", "3"], "GET", "/api/task-board?limit=3", undefined],
    ["move", ["card-a", "review", "--note", "check"], "POST", "/api/tasks/card-a/board", { lane: "review", note: "check" }],
    ["assign", ["card-a", "review"], "POST", "/api/tasks/card-a/board", { assignee: "review" }],
    ["assign", ["card-a", "none"], "POST", "/api/tasks/card-a/board", { assignee: null }],
    ["comment", ["card-a"], "GET", "/api/tasks/card-a/board/comments", undefined],
    ["comment", ["card-a", "plain", "text"], "POST", "/api/tasks/card-a/board/comments", { text: "plain text" }],
    ["comment", ["card-a", "--api-key-stdin"], "POST", "/api/tasks/card-a/board/comments", { text: "--api-key-stdin" }],
    ["depends", ["card-a"], "GET", "/api/tasks/card-a/board/dependencies", undefined],
    ["depends", ["card-a", "card-b", "card-c"], "POST", "/api/tasks/card-a/board", { dependsOn: ["card-b", "card-c"] }],
    ["depends", ["card-a", "none"], "POST", "/api/tasks/card-a/board", { dependsOn: [] }],
  ] as const)("sends %s through its existing scoped route", async (sub, args, method, path, body) => {
    expect(await taskBoardCommand(sub, [...args], f.deps)).toBe(0);
    const [url, init] = f.fetch.mock.calls[0]!;
    expect(String(url)).toBe(serve.baseUrl + path);
    expect(init).toMatchObject({ method, redirect: "error", signal: expect.any(AbortSignal) });
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    expect(init?.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(body);
    expect(f.findServe).toHaveBeenCalledWith("/fixture", "/work");
    expect(f.verifyServe).toHaveBeenCalledWith(serve);
    expect(f.write.mock.calls.flat().join("")).not.toContain(token);
  });

  it("uses explicit stdin and groups the human-readable board by lane", async () => {
    expect(await taskBoardCommand("board", ["--api-key-stdin"], f.deps)).toBe(0);
    expect(f.readToken).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.write.mock.calls[0]?.[0]).toContain("doing (1)\n  card-a  @review");
  });

  it("fails W5 before consulting state, credentials or networking", async () => {
    f.isOperator.mockReturnValue(false);
    expect(await taskBoardCommand("comment", ["card-a"], f.deps)).toBe(77);
    expect(f.stateDir).not.toHaveBeenCalled();
    expect(f.findServe).not.toHaveBeenCalled();
    expect(f.readToken).not.toHaveBeenCalled();
    expect(f.fetch).not.toHaveBeenCalled();
  });

  it("refuses a serve URL outside the verified local listener before reading a token", async () => {
    f.findServe.mockResolvedValue({ ...serve, baseUrl: "http://192.0.2.10:8787" });
    expect(await taskBoardCommand("board", [], f.deps)).toBe(1);
    expect(f.readToken).not.toHaveBeenCalled();
    expect(f.fetch).not.toHaveBeenCalled();
  });

  it("refuses if the listener or operator identity changes before sending", async () => {
    f.verifyServe.mockResolvedValueOnce(false);
    expect(await taskBoardCommand("board", [], f.deps)).toBe(1);
    f.isOperator.mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(await taskBoardCommand("board", [], f.deps)).toBe(77);
    expect(f.fetch).not.toHaveBeenCalled();
  });

  it("does not print server error bodies or exceptions carrying bearer values", async () => {
    f.fetch.mockResolvedValueOnce(Response.json({ error: token }, { status: 403 }));
    expect(await taskBoardCommand("board", [], f.deps)).toBe(1);
    f.fetch.mockRejectedValueOnce(new Error(token));
    expect(await taskBoardCommand("board", [], f.deps)).toBe(1);
    expect(f.writeError.mock.calls.flat().join("")).toContain("HTTP 403");
    expect(f.writeError.mock.calls.flat().join("")).not.toContain(token);
    expect(f.write).not.toHaveBeenCalled();
  });

  it.each([
    ["board", ["--limit", "0"]], ["move", ["card-a", "later"]],
    ["comment", ["..", "text"]], ["depends", ["card-a", "card/b"]],
  ] as const)("rejects malformed %s arguments before reading any state", async (sub, args) => {
    expect(await taskBoardCommand(sub, [...args], f.deps)).toBe(2);
    expect(f.findServe).not.toHaveBeenCalled();
    expect(f.readToken).not.toHaveBeenCalled();
  });
});

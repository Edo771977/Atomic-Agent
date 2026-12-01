import { afterEach, expect, it, vi } from "vitest";
import { startTestHarness, type Harness } from "./test-harness.js";
import { createHttpServer, type HttpServerHandle } from "./http-server.js";
import { buildRouteTable } from "./route-table.js";
import { hashHttpToken } from "./http-token-store.js";
import { EXTENSIONS_HEADER } from "./openai-chat-completions.js";

let harness: Harness | undefined;
let server: HttpServerHandle | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  await harness?.cleanup();
  server = undefined; harness = undefined;
});

const breaker = { type: "loop_detected", level: "breaker", tool: "test.noop", count: 12,
  detector: "wandering", stepIndex: 11 } as const;

async function setup() {
  harness = await startTestHarness();
  server = await createHttpServer({ runtime: harness.runtime, host: "127.0.0.1", port: 0,
    networkServe: true, apiKey: "owner-fixture", routes: buildRouteTable(),
    namedTokens: () => [{ name: "member-fixture", role: "member", sha256: hashHttpToken("member-token"), createdAt: "" }],
  });
  const post = (sessionId: string, token = "member-token") => fetch(`http://127.0.0.1:${server!.port}/v1/chat/completions`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", [EXTENSIONS_HEADER]: "1" },
    body: JSON.stringify({ model: "atomic-agent", stream: true, session_id: sessionId, messages: [{ role: "user", content: "hello" }] }),
  });
  return { runtime: harness.runtime, post };
}

it("keeps the breaker frame in the named caller's selected chat and excludes extra event fields", async () => {
  const { runtime, post } = await setup();
  const selected = runtime.createSession();
  const other = runtime.createSession();
  const actual = runtime.runTurn.bind(runtime);
  const run = vi.spyOn(runtime, "runTurn").mockImplementation(async (...args) => {
    expect(args[2]?.requestedByToken).toBe("member-fixture");
    args[2]?.eventHook?.({ ...breaker, privateFixture: "must not leave the event" } as typeof breaker);
    return actual(...args);
  });
  const response = await post(selected.id);
  expect(response.status).toBe(200);
  const text = await response.text();
  const payload = /event: loop_stopped\ndata: ([^\n]+)/.exec(text)?.[1];
  expect(payload).toBeDefined();
  expect(JSON.parse(payload!)).toEqual({ object: "atomic.loop_stopped", session_id: selected.id,
    step_index: 11, tool: "test.noop", detector: "wandering" });
  expect(text).not.toContain(other.id);
  expect(text).not.toContain("must not leave the event");
  expect(run).toHaveBeenCalledTimes(1);
});

it("rejects a named caller's request for an incognito chat before installing the stream hook", async () => {
  const { runtime, post } = await setup();
  const hidden = runtime.createSession({ incognito: true });
  const run = vi.spyOn(runtime, "runTurn");
  const response = await post(hidden.id);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("loop_stopped");
  expect(run).not.toHaveBeenCalled();
});

it("withholds the breaker frame and aborts when the selected chat becomes tainted during streaming", async () => {
  const { runtime, post } = await setup();
  const selected = runtime.createSession();
  let restricted = false;
  vi.spyOn(runtime, "serveRefusal").mockImplementation(() => restricted ? "restricted" : null);
  const actual = runtime.runTurn.bind(runtime);
  vi.spyOn(runtime, "runTurn").mockImplementation(async (...args) => {
    restricted = true;
    args[2]?.eventHook?.(breaker);
    expect(args[2]?.signal?.aborted).toBe(true);
    return actual(...args);
  });
  const response = await post(selected.id);
  const text = await response.text();
  expect(text).not.toContain("loop_stopped");
  expect(text).not.toContain("test.noop");
});

import { expect, it, vi } from "vitest";
import { detectLocalServers } from "./detect-local-servers.js";

const admit = () => true;
const lm = "http://127.0.0.1:1234/v1/models";
const llama = "http://127.0.0.1:9931/v1/models";
const ollama = "http://127.0.0.1:11434/api/tags";

it("requests only three exact numeric loopback metadata URLs with no body, credentials or redirects", async () => {
  const request = vi.fn<typeof fetch>(async url => String(url) === ollama
    ? Response.json({ models: [{ name: "fixture:reader" }] })
    : Response.json({ data: [{ id: "fixture/reader" }] }));
  const found = await detectLocalServers({ fetch: request, admit });
  expect(request.mock.calls.map(([url]) => url)).toEqual([llama, ollama, lm]);
  for (const [, init] of request.mock.calls) {
    expect(init).toMatchObject({ method: "GET", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
    expect(init?.body).toBeUndefined();
    expect([...new Headers(init?.headers)]).toEqual([["accept", "application/json"]]);
  }
  expect(found.map(row => row.kind)).toEqual(["llama-app", "ollama", "lmstudio"]);
});

it("checks admission before transport and drops redirects and terminal controls", async () => {
  const request = vi.fn<typeof fetch>(async url => String(url) === lm
    ? Response.json({ data: [{ id: "ok/model" }, { id: "escape\u001b[33m" }, { id: "a".repeat(129) }] })
    : new Response(null, { status: 302, headers: { location: "https://fixture.invalid/outside" } }));
  const found = await detectLocalServers({ fetch: request, admit: (providerId: string) => providerId !== "ollama" });
  expect(request.mock.calls.map(([url]) => url)).toEqual([llama, lm]);
  expect(found.map(row => row.models)).toEqual([["ok/model"]]);
});

it("bounds both the declared and actual body before decoding; remaining targets still answer", async () => {
  const oversized = JSON.stringify({ models: [{ name: "a".repeat(70_000) }] });
  const request = vi.fn<typeof fetch>(async url => {
    if (String(url) === llama) return new Response('{"data":[{"id":"wrong"}]}', { headers: { "content-length": "70000" } });
    if (String(url) === ollama) return new Response(oversized);
    return Response.json({ data: [{ id: "ok/model" }] });
  });
  const found = await detectLocalServers({ fetch: request, admit });
  expect(found.map(row => row.kind)).toEqual(["lmstudio"]);
});

it("rejects a cancelled request before starting any fetch", async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [] }));
  const reason = new Error("cancel fixture");
  await expect(detectLocalServers({ fetch: request, admit, signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
  expect(request).not.toHaveBeenCalled();
});

it("takes all policy decisions before any request", async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [] }));
  const admission = vi.fn(() => true).mockImplementationOnce(() => true).mockImplementationOnce(() => { throw new Error("policy unreadable"); });
  await expect(detectLocalServers({ fetch: request, admit: admission })).rejects.toThrow("unreadable");
  expect(request).not.toHaveBeenCalled();
});

it("limits and deduplicates safe identifiers without reusing raw bodies", async () => {
  const models = [{ id: "x" }, { id: "x" }, ...Array.from({ length: 150 }, (_, index) => ({ id: `test-${index}` }))];
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: models, secrets: "fixture ignored field" }));
  const found = await detectLocalServers({ fetch: request, admit: providerId => providerId === "lmstudio" });
  expect(found[0]?.models).toHaveLength(100);
  expect(found[0]?.models.slice(0, 3)).toEqual(["x", "test-0", "test-1"]);
  expect(JSON.stringify(found)).not.toContain("fixture ignored field");
});

it("shares one 800 ms timeout and propagates a caller abort while requests are pending", async () => {
  const deadline = new AbortController();
  const clock = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
  const controller = new AbortController();
  const request = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
    const signal = init?.signal;
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  try {
    const timeoutResult = detectLocalServers({ fetch: request, admit });
    expect(request).toHaveBeenCalledTimes(3);
    deadline.abort();
    await expect(timeoutResult).resolves.toEqual([]);
    expect(clock).toHaveBeenCalledExactlyOnceWith(800);
    clock.mockRestore();

    const inFlight = detectLocalServers({ fetch: request, admit, signal: controller.signal });
    const reason = new Error("operator cancelled the fixture");
    controller.abort(reason);
    await expect(inFlight).rejects.toBe(reason);
  } finally {
    clock.mockRestore();
  }
});

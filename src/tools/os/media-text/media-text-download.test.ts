import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchMediaModelResponse, boundedModelChunks } from "./media-text-download.js";
const policy = { networkAllowed: () => true, allowedDownloadOrigin: (url: string) => new URL(url).origin === "https://allowed.test" };
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());
describe("model transport (simulated fetch and byte streams)", () => {
  it("ordinary allowed model response accepted with one request and manual redirects", async () => {
    const fetch = vi.fn(async () => new Response("ordinary")); vi.stubGlobal("fetch", fetch);
    expect(await (await fetchMediaModelResponse("https://allowed.test/model", signal(), policy)).text()).toBe("ordinary");
    expect(fetch).toHaveBeenCalledTimes(1); expect(fetch.mock.calls[0]).toMatchObject(["https://allowed.test/model", { redirect: "manual", credentials: "omit" }]);
  });
  it("ordinary allowed redirect accepted", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/model" } })).mockResolvedValueOnce(new Response("ok")); vi.stubGlobal("fetch", fetch);
    expect((await fetchMediaModelResponse("https://allowed.test/start", signal(), policy)).status).toBe(200); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("redirect outside allowed origins refused before second request", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://outside.test/model" } })); vi.stubGlobal("fetch", fetch);
    await expect(fetchMediaModelResponse("https://allowed.test/start", signal(), policy)).rejects.toThrow(); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("offline and origin refusals make zero requests", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(fetchMediaModelResponse("https://allowed.test/model", signal(), { ...policy, networkAllowed: () => false })).rejects.toThrow();
    await expect(fetchMediaModelResponse("https://outside.test/model", signal(), policy)).rejects.toThrow(); expect(fetch).not.toHaveBeenCalled();
  });
  it("offline activated between hops prevents next request", async () => {
    let online = true; const fetch = vi.fn(async () => { online = false; return new Response(null, { status: 302, headers: { location: "/model" } }); }); vi.stubGlobal("fetch", fetch);
    await expect(fetchMediaModelResponse("https://allowed.test/start", signal(), { ...policy, networkAllowed: () => online })).rejects.toThrow(); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("streaming oversize stopped before yielding the offending chunk", async () => {
    const chunks: Uint8Array[] = []; const response = new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(4)); c.enqueue(new Uint8Array(5)); c.close(); } }));
    await expect((async () => { for await (const chunk of boundedModelChunks(response, 8, signal(), policy)) chunks.push(chunk); })()).rejects.toThrow();
    expect(chunks.map(x => x.length)).toEqual([4]);
  });
  it("ordinary stream at exact bound accepted", async () => {
    const chunks: Uint8Array[] = []; for await (const chunk of boundedModelChunks(new Response("ordinary"), 8, signal(), policy)) chunks.push(chunk);
    expect(Buffer.concat(chunks).toString()).toBe("ordinary");
  });
  it("declared oversize rejected before consuming body", async () => {
    const response = new Response("short", { headers: { "content-length": "513000000" } });
    await expect((async () => { for await (const _chunk of boundedModelChunks(response, 8, signal(), policy)) {} })()).rejects.toThrow();
  });
  it("cancellation withholds late response bytes", async () => {
    const c = new AbortController(); c.abort(); vi.stubGlobal("fetch", vi.fn(async () => new Response("late")));
    await expect(fetchMediaModelResponse("https://allowed.test/model", c.signal, policy)).rejects.toThrow();
  });
});

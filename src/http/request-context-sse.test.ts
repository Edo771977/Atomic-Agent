import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { beginSse } from "./request-context.js";

function response() {
  const events = new EventEmitter();
  return Object.assign(events, {
    writeHead: vi.fn(), flushHeaders: vi.fn(), write: vi.fn(() => true),
    end: vi.fn(), writableEnded: false,
  });
}

describe("quiet SSE response commitment", () => {
  it("opens a quiet response before any event or heartbeat", () => {
    const res = response();
    const writer = beginSse(res as unknown as ServerResponse, { "access-control-allow-origin": "https://example.test" });
    expect(res.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({
      "content-type": "text/event-stream; charset=utf-8",
      "access-control-allow-origin": "https://example.test",
    }));
    expect(res.flushHeaders).toHaveBeenCalledOnce();
    expect(res.writeHead.mock.invocationCallOrder[0]).toBeLessThan(res.flushHeaders.mock.invocationCallOrder[0]!);
    expect(res.write).not.toHaveBeenCalled();
    writer.close();
  });

  it("still refuses all event data after authorization is revoked", () => {
    const res = response();
    const onUnauthorized = vi.fn();
    let authorized = true;
    const writer = beginSse(res as unknown as ServerResponse, {}, { stillAuthorized: () => authorized, onUnauthorized });
    authorized = false;
    expect(writer.writeEvent("private", { secret: "sentinel" })).toBe(false);
    expect(writer.writeRaw("sentinel")).toBe(false);
    expect(res.write).not.toHaveBeenCalled();
    expect(res.end).toHaveBeenCalledOnce();
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("supports embedded response adapters without flushHeaders", () => {
    const res = response();
    Reflect.deleteProperty(res, "flushHeaders");
    const writer = beginSse(res as unknown as ServerResponse);
    expect(writer.writeEvent("ready", {})).toBe(true);
    writer.close();
  });
});


it("commits the approval event stream headers exactly once", async () => {
 const {createApprovalEventsHandler}=await import("./route-approval.js");
 const res=response();
 const ctx={runtime:{approvals:{isPending:()=>true}},approvalBus:{prune:vi.fn(),snapshot:()=>[],subscribe:()=>()=>{}}} as unknown as import("./request-context.js").HandlerContext;
 const pending=createApprovalEventsHandler()({} as never,res as unknown as ServerResponse,ctx);
 try { expect(res.flushHeaders).toHaveBeenCalledOnce(); }
 finally { res.emit("close");await pending; }
});

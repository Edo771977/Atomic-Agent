import type { HostRequest, HostRequestType } from "./sidecar-events.js";
import type { StdioProtocol } from "./stdio-protocol.js";

export type RouteHandler<TPayload = unknown, TResult = unknown> = (
  request: HostRequest<HostRequestType, TPayload>,
) => Promise<TResult> | TResult;

/**
 * Dispatches incoming host requests to registered async handlers and
 * automatically writes a response (or error response) back through the
 * protocol. Every handler is wrapped in a try/catch so a single failing
 * route cannot crash the sidecar.
 */
export class MessageRouter {
  private readonly handlers = new Map<HostRequestType, RouteHandler>();

  constructor(private readonly protocol: StdioProtocol) {
    protocol.onRequest((request) => {
      void this.dispatch(request);
    });
  }

  register<TPayload, TResult>(
    type: HostRequestType,
    handler: RouteHandler<TPayload, TResult>,
  ): void {
    this.handlers.set(type, handler as RouteHandler);
  }

  private async dispatch(request: HostRequest): Promise<void> {
    const handler = this.handlers.get(request.type);
    if (!handler) {
      this.protocol.respond(request.id, {}, false, {
        message: `no handler for request type: ${request.type}`,
        code: "unknown_request",
      });
      return;
    }
    try {
      const result = await handler(request);
      this.protocol.respond(request.id, result);
    } catch (err) {
      // Keep the thrown value inside the runtime. A transport error may
      // contain credentials, local paths and provider response bodies.
      const message = err instanceof Error && err.message.startsWith("invalid sessionId:")
        ? "invalid sessionId"
        : err instanceof Error && err.message === "no active runtime — call start_session first"
          ? "no active runtime — call start_session first"
          : "The request failed.";
      this.protocol.respond(request.id, {}, false, {
        message,
        code: "handler_failed",
      });
      this.protocol.emitEvent("error", {
        message,
        code: "handler_failed",
      });
    }
  }
}

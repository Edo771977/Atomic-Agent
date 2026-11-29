import { REQUEST_ERROR_MESSAGES, SidecarRequestError } from "./request-error.js";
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

  /** Parameter-reading routes opt into object validation; parameterless routes stay permissive. */
  registerObjectPayload<TPayload, TResult>(
    type: HostRequestType,
    handler: RouteHandler<TPayload, TResult>,
  ): void {
    this.register<TPayload, TResult>(type, request => {
      if (typeof request.payload !== "object" || request.payload === null || Array.isArray(request.payload)) {
        throw new SidecarRequestError("invalid_params");
      }
      return handler(request);
    });
  }

  private async dispatch(request: HostRequest): Promise<void> {
    const handler = this.handlers.get(request.type);
    if (!handler) {
      this.protocol.respond(request.id, {}, false, {
        message: REQUEST_ERROR_MESSAGES.unknown_method,
        code: "unknown_method",
      });
      return;
    }
    try {
      const result = await handler({ ...request, payload: request.payload ?? {} });
      this.protocol.respond(request.id, result);
    } catch (err) {
      // Keep the thrown value inside the runtime. A transport error may
      // contain credentials, local paths and provider response bodies.
      const code = err instanceof SidecarRequestError ? err.code : "handler_failed";
      const error = { code, message: REQUEST_ERROR_MESSAGES[code] };
      this.protocol.respond(request.id, {}, false, error);
      this.protocol.emitEvent("error", error);
    }
  }
}

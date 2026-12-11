/** Sidecar UI preview. Raster only: no HTML/JS is returned to the frontend. */
import type { AgentRuntime } from "../runtime/runtime-contract.js";
import type { SessionState } from "../session/session-state.js";
import type { MessageRouter } from "./message-router.js";
import type { AppOpenPayload, AppOpenResult } from "./sidecar-events.js";
import { SidecarRequestError } from "./request-error.js";
import { sessionIdError } from "../session/session-id.js";
import { isAppId } from "../tools/app/app-format.js";
import { ApprovalDeniedError } from "../approval/dangerous-tool.js";
import { AppContentChangedError, createAppUiOpener } from "../tools/app/app-tools.js";
import { runtimeAppAccess } from "../runtime/runtime-app-access.js";
export function registerAppUiRoute(router: MessageRouter, current: () => { runtime: AgentRuntime; session: SessionState; cancelScope: { signal: AbortSignal } } | null) {
  let busy = false;
  router.registerObjectPayload<AppOpenPayload, AppOpenResult>("app_open", async request => {
    const payload = request.payload;
    if (Object.keys(payload).sort().join() !== "id,sessionId" || sessionIdError(payload.sessionId) || !isAppId(payload.id)) throw new SidecarRequestError("invalid_params");
    const owner = current(); if (!owner) throw new SidecarRequestError("invalid_request");
    if (owner.session.id !== payload.sessionId) throw new SidecarRequestError("session_mismatch");
    if (busy) throw new SidecarRequestError("session_busy"); busy = true;
    const signal = owner.cancelScope.signal;
    try {
      const result = await createAppUiOpener(runtimeAppAccess(owner.runtime.config, { approvals: owner.runtime.approvals, approvalRequired: true }))(payload.id,
        { sessionId: owner.session.id, workingDir: owner.session.workingDir, stepIndex: 0, signal, incognito: owner.session.incognito !== undefined });
      if (current()?.session.id !== owner.session.id || signal.aborted) throw new SidecarRequestError("session_busy"); return result;
    } catch (error) {
      if (error instanceof SidecarRequestError) throw error;
      if (error instanceof AppContentChangedError) throw new SidecarRequestError("app_content_changed");
      if (error instanceof ApprovalDeniedError) throw new SidecarRequestError("app_preview_declined");
      throw new SidecarRequestError("app_preview_unavailable");
    } finally { busy = false; }
  });
}

/** Bound model-call presentation; HTML never enters a sidecar tool-start payload. */
export function appCallArgs(tool: string, args: Record<string, unknown>, mask: (text: string) => string): Record<string, unknown> {
  if (!tool.startsWith("app.")) return args;
  const id = typeof args.id === "string" && args.id.length <= 64 ? mask(args.id) : "[app id omitted]";
  return { ...(args.id === undefined ? {} : { id: id.length <= 200 ? id : "[app id omitted]" }), ...(args.html === undefined ? {} : { html: "[local app content omitted]" }) };
}

/** #2047 sw4 inert policy. This module creates no browser, process or capability. */
import { isAppId } from "./app-format.js";
export const APP_RENDERER_MESSAGE_MAX_BYTES = 4096;
export function appRendererPolicy(id: string) {
  if (!isAppId(id)) throw new Error("App renderer policy refused.");
  return Object.freeze({ available: false, reason: "electron-renderer-not-installed",
    origin: `atomic-app://${id}`, partition: `atomic-app-${id}`, persist: false,
    preload: null, nodeIntegration: false, contextIsolation: true, sandbox: true,
    credentials: "omit", network: "none", runtimeBridge: false,
    popups: false, navigation: false, webview: false, permissions: false, downloads: false,
    csp: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-scripts",
  } as const);
}
/** Host must call only for the initial document. No subresource, redirect or navigation admission. */
export function appRendererRequestAllowed(id: string, url: string, initialDocument: boolean): boolean {
  if (!isAppId(id) || initialDocument !== true) return false;
  // Exact spelling avoids URL normalization turning traversal into admission.
  return url === `atomic-app://${id}/`;
}
/** An optional UI readiness event only; it confers no runtime authority and has no installed channel. */
export function parseAppRendererMessage(raw: string, id: string): Readonly<{ version: 1; type: "ready"; appId: string }> | null {
  if (!isAppId(id) || typeof raw !== "string" || raw.length > APP_RENDERER_MESSAGE_MAX_BYTES || Buffer.byteLength(raw, "utf8") > APP_RENDERER_MESSAGE_MAX_BYTES) return null;
  let value: unknown; try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== "appId,type,version" || v.version !== 1 || v.type !== "ready" || v.appId !== id) return null;
  return Object.freeze({ version: 1, type: "ready", appId: id });
}

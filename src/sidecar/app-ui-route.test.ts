import { beforeEach, expect, it, vi } from "vitest";
import { registerAppUiRoute, appCallArgs } from "./app-ui-route.js";
import { AppContentChangedError } from "../tools/app/app-tools.js";
import { ApprovalDeniedError } from "../approval/dangerous-tool.js";
import { REQUEST_ERROR_MESSAGES } from "./request-error.js";
import type { MessageRouter } from "./message-router.js";
const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("../tools/app/app-tools.js", async original => ({ ...await original<typeof import("../tools/app/app-tools.js")>(), createAppUiOpener: () => open }));
vi.mock("../runtime/runtime-app-access.js", () => ({ runtimeAppAccess: () => ({}) }));
const image = { mimeType: "image/jpeg", base64: "/9j/AA==" };
let owner: { session: { id: string; workingDir: string }; runtime: object; cancelScope: { signal: AbortSignal } } | null;
let handler: (request: unknown) => Promise<unknown>, controller: AbortController;
beforeEach(() => {
  open.mockReset(); open.mockResolvedValue(image); controller = new AbortController();
  owner = { session: { id: "apps", workingDir: "/inert" }, runtime: {}, cancelScope: { signal: controller.signal } };
  const router = { registerObjectPayload: (_type: string, callback: typeof handler) => { handler = callback; } } as unknown as MessageRouter;
  registerAppUiRoute(router, () => owner as never);
});
const request = (payload: unknown = { sessionId: "apps", id: "ordinary" }) => handler({ kind: "request", type: "app_open", id: "one", payload });
it("rejects extra fields, invalid ids and foreign sessions before opening, then accepts ordinary use", async () => {
  for (const payload of [{ sessionId: "apps", id: "../foreign" }, { sessionId: "apps", id: "ordinary", html: "untrusted" }, { sessionId: "../foreign", id: "ordinary" }]) await expect(request(payload)).rejects.toHaveProperty("code", "invalid_params");
  await expect(request({ sessionId: "other", id: "ordinary" })).rejects.toHaveProperty("code", "session_mismatch"); expect(open).not.toHaveBeenCalled();
  expect(await request()).toEqual(image);
});
it("requires a live owning session and returns only a bounded raster response", async () => {
  const initial = owner; owner = null; await expect(request()).rejects.toHaveProperty("code", "invalid_request"); owner = initial;
  expect(await request()).toEqual(image); expect(open.mock.calls[0]?.[1]).toMatchObject({ sessionId: "apps", workingDir: "/inert", incognito: false });
});
it("keeps one UI opening active, retires old-session output, then permits a new request", async () => {
  let release!: () => void; open.mockImplementationOnce(async () => { await new Promise<void>(r => { release = r; }); return image; });
  const running = request(); await Promise.resolve(); await expect(request()).rejects.toHaveProperty("code", "session_busy");
  owner = { ...owner!, session: { id: "other-session", workingDir: "/replacement" } }; release(); await expect(running).rejects.toHaveProperty("code", "session_busy");
  expect(await request({ sessionId: "other-session", id: "ordinary" })).toEqual(image);
});
it("suppresses a cancelled response and allows the fresh cancellation scope", async () => {
  open.mockImplementationOnce(async () => { controller.abort(); return image; }); await expect(request()).rejects.toHaveProperty("code", "session_busy");
  owner!.cancelScope = { signal: new AbortController().signal }; expect(await request()).toEqual(image);
});
it("uses closed actionable errors for isolation, changed bytes and a human denial without raw secrets", async () => {
  for (const [error, code] of [[Error("inert-sensitive-host-path"), "app_preview_unavailable"], [new AppContentChangedError(), "app_content_changed"], [new ApprovalDeniedError("app.open", "inert-sensitive-reason"), "app_preview_declined"]] as const) {
    open.mockRejectedValueOnce(error); await expect(request()).rejects.toHaveProperty("code", code);
  }
  expect(REQUEST_ERROR_MESSAGES.app_preview_unavailable).toMatch(/Linux.*Bubblewrap/); expect(REQUEST_ERROR_MESSAGES.app_content_changed).toMatch(/new explicit approval/);
  expect(await request()).toEqual(image);
});
it("omits complete app HTML, masks id and bounds malformed tool-start arguments", () => {
  const secret = "inert-credential"; const mask = (text: string) => text.replaceAll(secret, "[redacted]");
  const payload = appCallArgs("app.create", { id: secret, name: secret, html: secret.repeat(100000) }, mask);
  expect(JSON.stringify(payload)).not.toContain(secret); expect(JSON.stringify(payload).length).toBeLessThan(400);
  expect(appCallArgs("os.fs.read", { path: "ordinary" }, mask)).toEqual({ path: "ordinary" });
});

it("keeps an approved preview when turn completion replaces active with the same session id", async () => {
  let release!: () => void;
  open.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); return image; });
  const pending = request(); await Promise.resolve();
  owner = { ...owner!, session: { ...owner!.session } };
  release(); expect(await pending).toEqual(image);
});

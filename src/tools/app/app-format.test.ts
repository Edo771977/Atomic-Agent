import { describe, expect, it } from "vitest";
import { join, resolve, win32 } from "node:path";
import { APP_MAX_BYTES, appPaths, isAppId, parseAppManifest, serializeAppManifest, sortApps } from "./app-format.js";

const manifest = { version: 1 as const, id: "local-dashboard-abc123", name: "Cruscotto città", createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-02T10:00:00.000Z", bytes: 42, entry: "index.html" as const, sourceChatId: "chat:123" };
it("round-trips the upstream version-1 manifest with deterministic keys and UTF-8", () => {
  const raw = serializeAppManifest(manifest);
  expect(raw).toBe(JSON.stringify(manifest, null, 2) + "\n");
  expect(parseAppManifest(raw, manifest.id)).toEqual(manifest);
  expect(serializeAppManifest({ ...manifest, name: "日本語" })).toContain("日本語");
});

describe("closed bounded manifest", () => {
  it.each([
    { version: 2 }, { id: "../secret" }, { entry: "../../secret.html" }, { bytes: APP_MAX_BYTES + 1 },
    { bytes: -1 }, { bytes: 1.5 }, { name: "x".repeat(81) }, { name: "line\nother" },
    { updatedAt: "yesterday" }, { createdAt: "2027-01-01T00:00:00.000Z" },
    { createdAt: "2026-12-01" }, { sourceChatId: "../chat" }, { extra: "unreviewed" },
  ])("rejects %j and accepts the ordinary manifest", changes => {
    expect(parseAppManifest(JSON.stringify({ ...manifest, ...changes }), manifest.id)).toBeNull();
    expect(parseAppManifest(JSON.stringify(manifest), manifest.id)).toEqual(manifest);
  });
  it("rejects bad JSON, arrays, wrong folder identity and oversized encoded metadata", () => {
    for (const raw of ["{", "[]", "null", " ".repeat(16385) + JSON.stringify(manifest)]) expect(parseAppManifest(raw, manifest.id)).toBeNull();
    expect(parseAppManifest(JSON.stringify(manifest), "another-app")).toBeNull();
    expect(() => serializeAppManifest({ ...manifest, version: 2 } as never)).toThrow("Invalid app manifest");
    expect(parseAppManifest(JSON.stringify({ ...manifest, name: "Progetto con spazi – Ω", bytes: 0 }), manifest.id)?.bytes).toBe(0);
  });
});

it.each(["../out", "a/b", "a\\b", "a:b", "a%2fb", "a..b", "a--b", "-a", "A", "a".repeat(65), "", ".trash"])("keeps %j out of store paths, accepting ordinary IDs", id => {
  expect(isAppId(id)).toBe(false);
  expect(appPaths(resolve("State folder"), id)).toBeNull();
  expect(isAppId("my-app-123")).toBe(true);
});

it("describes only the fixed app layout inside a nested state directory with spaces", () => {
  const state = resolve("project with spaces", "nested", "state");
  expect(appPaths(state, manifest.id)).toEqual({ root: join(state, "apps"), directory: join(state, "apps", manifest.id), manifest: join(state, "apps", manifest.id, "app.json"), page: join(state, "apps", manifest.id, "index.html"), versions: join(state, "apps", manifest.id, "versions") });
  expect(appPaths("relative state", manifest.id)).toBeNull();
  if (process.platform === "win32") expect(appPaths("R:\\Project with spaces\\state", manifest.id)?.page).toBe(win32.join("R:\\Project with spaces\\state", "apps", manifest.id, "index.html"));
});

it("sorts a copy deterministically by newest update then ID", () => {
  const first = { ...manifest, id: "a" }, second = { ...manifest, id: "b" };
  const input = [second, first];
  expect(sortApps(input).map(app => app.id)).toEqual(["a", "b"]);
  expect(input).toEqual([second, first]);
  expect(sortApps([first, { ...second, updatedAt: "2026-12-03T10:00:00.000Z" }])[0]!.id).toBe("b");
});

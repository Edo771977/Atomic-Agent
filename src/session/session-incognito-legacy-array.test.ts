import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isIncognitoSession } from "./incognito.js";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";

const legacyMarkers = [
  { label: "empty array", marker: [], private: true },
  { label: "array containing an object", marker: [{ since: 1, owner: "legacy" }], private: true },
  { label: "object", marker: { since: 1, owner: "legacy" }, private: true },
  { label: "null", marker: null, private: false },
  { label: "string", marker: "legacy", private: false },
];

describe("legacy incognito arrays stay out of public projections", () => {
  let dir: string;
  let store: SessionStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "atomic-agent-incognito-array-"));
    store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function chat(id: string, stamp: number, trashed: boolean) {
    const state = createEmptySessionState({
      id, workingDir: "/w",
      metadata: { title: id === "legacy" ? "LegacyPrivateTitleSentinel" : id, ...(trashed ? { trashed: true, trashedSetAt: stamp } : {}) },
    });
    state.updatedAt = stamp;
    state.turns.push({ kind: "user", text: id === "legacy" ? "LegacyPrivateTextSentinel" : id, at: stamp });
    expect(store.save(state)).toBe(true);
    return state;
  }

  for (const trashed of [false, true]) {
    it.each(legacyMarkers)(`matches privacy classification for $label before list limits, trashed=${trashed}`, fixture => {
      chat("public-normal", 500, false);
      chat("public-trash", 1_000, true);
      chat("legacy", 2_000, trashed);
      // Reproduce a legacy row without passing an invalid mark through the writer.
      store.getDatabaseHandleForRetention().prepare("UPDATE sessions SET payload = json_set(payload, '$.incognito', json(?)) WHERE id = ?")
        .run(JSON.stringify(fixture.marker), "legacy");

      const privacy = store.getSessionPrivacy("legacy");
      const incognito = isIncognitoSession(store.load("legacy"));
      const recentVisible = store.listRecent(20).some(state => state.id === "legacy");
      const load = vi.spyOn(store, "load");
      const trashRows = store.listTrashed(1);
      const normalRows = store.listSummaryPage({ limit: 1 });

      expect(load).not.toHaveBeenCalled();
      expect({ privacy, incognito, recentVisible, trash: trashRows.map(row => row.id), normal: normalRows.map(row => row.id) }).toEqual({
        privacy: fixture.private,
        incognito: fixture.private,
        recentVisible: !fixture.private,
        trash: !fixture.private && trashed ? ["legacy"] : ["public-trash"],
        normal: !fixture.private && !trashed ? ["legacy"] : ["public-normal"],
      });
      if (fixture.private) expect(JSON.stringify([...trashRows, ...normalRows])).not.toContain("LegacyPrivate");
    });
  }
});

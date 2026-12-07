import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";

const invisibleKinds = ["private", "hidden", "withheld", "internal", "subagent", "fusionWorker", "workerId", "incognito"] as const;
type InvisibleKind = typeof invisibleKinds[number];

describe("SessionStore.listTrashed — privacy, limits and folder scope", () => {
  let tmp: string;
  let store: SessionStore;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "atomic-agent-trash-boundaries-"));
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  function trashed(id: string, stamp: number, workingDir = "/w", invisible?: InvisibleKind) {
    const state = createEmptySessionState({
      id: invisible === "workerId" ? `s-w-${id}` : id,
      workingDir,
      metadata: { trashed: true, trashedSetAt: stamp },
      ...(invisible === "incognito" ? { incognito: store.newIncognitoMark() } : {}),
    });
    if (invisible && invisible !== "workerId" && invisible !== "incognito") {
      state.metadata = {
        ...state.metadata,
        [invisible]: invisible === "fusionWorker" ? { parentSessionId: "fixture-parent", taskId: "fixture-task" } : true,
      };
    }
    state.updatedAt = stamp;
    state.turns.push({ kind: "user", text: `sentinel-${id}`, at: stamp });
    expect(store.save(state)).toBe(true);
    return state;
  }

  it.each(invisibleKinds)("excludes %s before the limit without loading its transcript", invisible => {
    trashed("public-old", 1_000);
    for (let n = 0; n < 3; n += 1) trashed(`invisible-${n}`, 2_000 + n, "/w", invisible);
    const load = vi.spyOn(store, "load");

    const rows = store.listTrashed(1);

    expect(load).not.toHaveBeenCalled();
    expect(rows.map(row => row.id)).toEqual(["public-old"]);
  });

  it("keeps an older public row reachable behind a mixed page of invisible rows", () => {
    trashed("public-old", 1_000);
    invisibleKinds.forEach((kind, n) => trashed(`invisible-${kind}`, 2_000 + n, "/w", kind));
    const load = vi.spyOn(store, "load");

    const rows = store.listTrashed(1);

    expect(load).not.toHaveBeenCalled();
    expect(rows.map(row => row.id)).toEqual(["public-old"]);
  });

  it("returns an empty list for NaN without throwing", () => {
    trashed("public", 1_000);
    let rows: ReturnType<SessionStore["listTrashed"]> | undefined;
    expect(() => { rows = store.listTrashed(Number.NaN); }).not.toThrow();
    expect(rows).toEqual([]);
  });

  it.each([-1, -999, -0.5])("returns an empty list for a negative limit %s", limit => {
    trashed("public", 1_000);
    expect(store.listTrashed(limit)).toEqual([]);
  });

  it("applies folder scope before the limit without loading sessions", () => {
    trashed("inside-old", 1_000, "/inside");
    for (let n = 0; n < 3; n += 1) trashed(`outside-${n}`, 2_000 + n, "/outside");
    const load = vi.spyOn(store, "load");

    const rows = store.listTrashed({ limit: 1, workingDir: "/inside" });

    expect(load).not.toHaveBeenCalled();
    expect(rows.map(row => row.id)).toEqual(["inside-old"]);
  });

  it("returns no rows when the requested folder has no Trash", () => {
    trashed("outside", 1_000, "/outside");
    expect(store.listTrashed({ limit: 1, workingDir: "/missing" })).toEqual([]);
  });
});

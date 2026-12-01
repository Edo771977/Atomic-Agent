import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MemoryStore, type MemoryEntry } from "../memory-store.js";
import { LinkStore } from "../links/link-store.js";

import { clusterEpisodes } from "./clustering.js";

interface Harness {
  memoryStore: MemoryStore;
  linkStore: LinkStore;
  dispose: () => void;
}

function makeHarness(): Harness {
  const dir = mkdtempSync(join(tmpdir(), "atomic-cluster-"));
  const memoryStore = new MemoryStore({
    dbFile: join(dir, "memory.sqlite"),
    maxEntries: 100,
  });
  const linkStore = new LinkStore({
    db: memoryStore.getDatabaseHandleForEmbeddings(),
  });
  return {
    memoryStore,
    linkStore,
    dispose: () => {
      memoryStore.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function seed(h: Harness, content: string, tags: string[] = []): MemoryEntry {
  return h.memoryStore.store({ content, source: "agent", tags });
}

describe("clusterEpisodes (phase 5)", () => {
  let h: Harness;

  beforeEach(() => {
    h = makeHarness();
  });

  afterEach(() => {
    h.dispose();
  });

  it("returns no clusters when the candidate set is empty", () => {
    const out = clusterEpisodes(
      [],
      { minClusterSize: 2, requireSharedTag: false, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(out).toEqual([]);
  });

  it("emits one connected component above the size floor", () => {
    const a = seed(h, "note A", ["pnpm"]);
    const b = seed(h, "note B", ["pnpm"]);
    const c = seed(h, "note C", ["pnpm"]);
    h.linkStore.add({ fromId: a.id, toId: b.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: b.id, toId: c.id, kind: "RELATES_TO" });

    const clusters = clusterEpisodes(
      [a, b, c],
      { minClusterSize: 3, requireSharedTag: false, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.members).toEqual([a.id, b.id, c.id]);
  });

  it("drops components below the size floor", () => {
    const a = seed(h, "note A");
    const b = seed(h, "note B");
    const c = seed(h, "note C");
    h.linkStore.add({ fromId: a.id, toId: b.id, kind: "RELATES_TO" });
    // C is isolated.
    void c;

    const clusters = clusterEpisodes(
      [a, b, c],
      { minClusterSize: 3, requireSharedTag: false, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toEqual([]);
  });

  it("ignores edges to nodes outside the candidate set", () => {
    const a = seed(h, "note A");
    const b = seed(h, "note B");
    const outsider = seed(h, "note outside");
    h.linkStore.add({ fromId: a.id, toId: b.id, kind: "RELATES_TO" });
    h.linkStore.add({
      fromId: a.id,
      toId: outsider.id,
      kind: "RELATES_TO",
    });

    const clusters = clusterEpisodes(
      [a, b],
      { minClusterSize: 2, requireSharedTag: false, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.members).toEqual([a.id, b.id]);
  });

  it("requires shared tag and trims members lacking the majority tag (CC + tag-intersection)", () => {
    const a = seed(h, "note A", ["pnpm", "tooling"]);
    const b = seed(h, "note B", ["pnpm"]);
    const c = seed(h, "note C", ["pnpm"]);
    const d = seed(h, "note D", ["debug"]);
    h.linkStore.add({ fromId: a.id, toId: b.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: b.id, toId: c.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: c.id, toId: d.id, kind: "RELATES_TO" });

    const clusters = clusterEpisodes(
      [a, b, c, d],
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.members).toEqual([a.id, b.id, c.id]);
    expect(clusters[0]?.sharedTags).toEqual(["pnpm"]);
  });

  it.each(["project", "global"])("breaks linked pair ties by tag before workingDir (%s notes inserted first)", (firstGroup) => {
    const groups = firstGroup === "project"
      ? [{ tag: "a", workingDir: "/proj" }, { tag: "b", workingDir: null }]
      : [{ tag: "b", workingDir: null }, { tag: "a", workingDir: "/proj" }];
    const notes = groups.flatMap(({ tag, workingDir }) => [0, 1, 2].map((i) =>
      h.memoryStore.store({ content: `tied ${tag} advice ${i}`, tags: [tag], workingDir }),
    ));
    // One component forces the link pass to choose between equal-size pairs.
    for (let i = 1; i < notes.length; i += 1) {
      h.linkStore.add({ fromId: notes[i - 1]!.id, toId: notes[i]!.id, kind: "RELATES_TO" });
    }

    expect(clusterEpisodes(notes,
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 1 }, { linkStore: h.linkStore }))
      .toEqual([{
        members: notes.filter((entry) => entry.workingDir === "/proj").map((entry) => entry.id),
        sharedTags: ["a"],
      }]);
  });

  it("drops CCs that have no shared tag at all when requireSharedTag=true", () => {
    const a = seed(h, "note A");
    const b = seed(h, "note B");
    const c = seed(h, "note C");
    h.linkStore.add({ fromId: a.id, toId: b.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: b.id, toId: c.id, kind: "RELATES_TO" });

    const clusters = clusterEpisodes(
      [a, b, c],
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toEqual([]);
  });

  it("respects maxClusters cap and emits clusters in deterministic id order", () => {
    // Build two disconnected components.
    const a = seed(h, "note A", ["x"]);
    const b = seed(h, "note B", ["x"]);
    const c = seed(h, "note C", ["x"]);
    const d = seed(h, "note D", ["y"]);
    const e = seed(h, "note E", ["y"]);
    const f = seed(h, "note F", ["y"]);
    h.linkStore.add({ fromId: a.id, toId: b.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: b.id, toId: c.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: d.id, toId: e.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: e.id, toId: f.id, kind: "RELATES_TO" });

    const clusters = clusterEpisodes(
      [a, b, c, d, e, f],
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 1 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toHaveLength(1);
    // Lowest id (a) goes first.
    expect(clusters[0]?.members).toEqual([a.id, b.id, c.id]);
  });

  it("walks edges bidirectionally (incoming + outgoing)", () => {
    const a = seed(h, "note A", ["pnpm"]);
    const b = seed(h, "note B", ["pnpm"]);
    const c = seed(h, "note C", ["pnpm"]);
    // Only c -> a and c -> b; a/b have no outgoing links, but the BFS
    // should still find the CC via incoming.
    h.linkStore.add({ fromId: c.id, toId: a.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: c.id, toId: b.id, kind: "RELATES_TO" });

    const clusters = clusterEpisodes(
      [a, b, c],
      { minClusterSize: 3, requireSharedTag: false, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.members).toEqual([a.id, b.id, c.id]);
  });

  // Shape of the store in #903: every note carries tags (and the
  // `reflection` stamp), the link graph has 3 edges in total, and the
  // only 3-node link component shares no tag. Before the tag pass this
  // returned no cluster at all, so no lesson could ever form.
  it("groups by shared tag when the link graph is too thin to reach the floor (#903)", () => {
    const topics = ["pnpm", "docker", "git", "tests", "release"];
    const notes: MemoryEntry[] = [];
    for (let i = 0; i < 30; i += 1) {
      const topic = topics[i % topics.length]!;
      const extra = i % 2 === 0 ? ["general"] : [];
      notes.push(seed(h, `episode ${i} about ${topic}`, ["reflection", topic, ...extra]));
    }
    // RELATES_TO path 0 - 1 - 2 (topics pnpm, docker, git: no shared
    // topic tag) plus one DUPLICATES pair.
    h.linkStore.add({ fromId: notes[0]!.id, toId: notes[1]!.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: notes[1]!.id, toId: notes[2]!.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: notes[3]!.id, toId: notes[4]!.id, kind: "DUPLICATES" });

    const clusters = clusterEpisodes(
      notes,
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 5 },
      { linkStore: h.linkStore },
    );

    expect(clusters).toHaveLength(5);
    const byId = new Map(notes.map((n) => [n.id, n]));
    const seen = new Set<number>();
    for (const cluster of clusters) {
      const tag = cluster.sharedTags[0]!;
      expect(topics).toContain(tag);
      expect(cluster.members.length).toBeGreaterThanOrEqual(3);
      for (const id of cluster.members) {
        expect(byId.get(id)!.tags).toContain(tag);
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    }
  });

  it("keeps link clusters first and does not reuse their members in tag groups", () => {
    const a = seed(h, "note A", ["pnpm"]);
    const b = seed(h, "note B", ["pnpm"]);
    const c = seed(h, "note C", ["pnpm"]);
    const d = seed(h, "note D", ["pnpm"]);
    const e = seed(h, "note E", ["pnpm"]);
    const f = seed(h, "note F", ["pnpm"]);
    const g = seed(h, "note G", ["git"]);
    h.linkStore.add({ fromId: d.id, toId: e.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: e.id, toId: f.id, kind: "RELATES_TO" });

    const clusters = clusterEpisodes(
      [a, b, c, d, e, f, g],
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toEqual([
      { members: [d.id, e.id, f.id], sharedTags: ["pnpm"] },
      { members: [a.id, b.id, c.id], sharedTags: ["pnpm"] },
    ]);
  });

  it("does not group by tag when requireSharedTag=false (link-only mode unchanged)", () => {
    const a = seed(h, "note A", ["pnpm"]);
    const b = seed(h, "note B", ["pnpm"]);
    const c = seed(h, "note C", ["pnpm"]);

    const clusters = clusterEpisodes(
      [a, b, c],
      { minClusterSize: 3, requireSharedTag: false, maxClusters: 5 },
      { linkStore: h.linkStore },
    );
    expect(clusters).toEqual([]);
  });

  it("uses the same ASCII tag identity in link and tag passes, with link priority", () => {
    const linked = ["Deploy", "deploy", "DEPLOY"].map((tag, i) => seed(h, `linked deploy ${i}`, [tag]));
    const unlinked = [0, 1, 2].map((i) => seed(h, `unlinked deploy ${i}`, ["deploy"]));
    h.linkStore.add({ fromId: linked[0]!.id, toId: linked[1]!.id, kind: "RELATES_TO" });
    h.linkStore.add({ fromId: linked[1]!.id, toId: linked[2]!.id, kind: "RELATES_TO" });
    expect(clusterEpisodes([...linked, ...unlinked],
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 5 }, { linkStore: h.linkStore }))
      .toEqual([
        { members: linked.map((entry) => entry.id), sharedTags: ["deploy"] },
        { members: unlinked.map((entry) => entry.id), sharedTags: ["deploy"] },
      ]);
  });

  it.each([
    { label: "tag before its longer prefix", tags: ["deploy", "deploy prod"], dirs: ["/proj/a", "/proj/a"] },
    { label: "directory before its longer prefix", tags: ["deploy", "deploy"], dirs: ["/proj/a", "/proj/a prod"] },
    { label: "global before project directory", tags: ["deploy", "deploy"], dirs: [null, "/proj/a"] },
  ])("breaks majority ties by $label", ({ tags, dirs }) => {
    // Insert the losing group first so neither ids nor insertion order
    // can stand in for the string comparison.
    const notes = [1, 1, 1, 0, 0, 0].map((group, i) => h.memoryStore.store({
      content: `tied deployment note ${i}`, tags: [tags[group]!], workingDir: dirs[group],
    }));
    for (let i = 1; i < notes.length; i++) {
      h.linkStore.add({ fromId: notes[i - 1]!.id, toId: notes[i]!.id, kind: "RELATES_TO" });
    }
    expect(clusterEpisodes(notes,
      { minClusterSize: 3, requireSharedTag: true, maxClusters: 1 }, { linkStore: h.linkStore }))
      .toEqual([{ members: notes.slice(3).map((note) => note.id), sharedTags: [tags[0]!] }]);
  });
});

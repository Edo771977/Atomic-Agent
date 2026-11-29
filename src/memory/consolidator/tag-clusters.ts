import type { MemoryEntry } from "../memory-store.js";

/**
 * Tag-first grouping for consolidation candidates that no link
 * component claimed (#903).
 *
 * The link graph is usually thin (a few edges for hundreds of notes),
 * so link components alone rarely reach `minClusterSize` and the
 * consolidator never wrote a lesson. Shared tags are the grouping
 * signal that every note carries, so the notes left over after the
 * link pass are grouped by tag here.
 *
 * Rules:
 *   - A group has exactly one workingDir; global notes (null) never
 *     join project notes. The caller already partitions constraint scopes.
 *   - Provenance and lifecycle tags (`reflection` is stamped on every
 *     reflected note, `superseded` on every replaced one) say nothing
 *     about the topic and are never used to group.
 *   - Rarer tags go first: a tag held by 4 notes names a narrower
 *     topic than one held by 300. Ties break by tag name so the order
 *     is deterministic.
 *   - Each note joins at most one group, and a group holds at most
 *     `TAG_CLUSTER_MAX_MEMBERS` notes (oldest ids first) so one broad
 *     tag cannot pour hundreds of notes into a single distill prompt.
 *     The rest stay candidates for a later tick.
 */
export const TAG_CLUSTER_MAX_MEMBERS = 12;

// `reflection`: reflection-runner.ts stamps it on every reflected note.
// `superseded`: SUPERSEDED_NOTE_TAG in reconcile/note-reconcile-runner.ts
// (not imported, so this pure module does not pull the LLM client in).
const NON_TOPIC_TAGS: ReadonlySet<string> = new Set([
  "reflection",
  "superseded",
]);

/** False for provenance/lifecycle tags that do not name a topic. */
export function isTopicTag(tag: string): boolean {
  return tag.length > 0 && !NON_TOPIC_TAGS.has(normalizeClusteringTag(tag));
}

/** Clustering identity only: fold ASCII case, never Unicode lookalikes. */
export function normalizeClusteringTag(tag: string): string {
  return tag.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export interface TagCluster {
  members: number[];
  sharedTags: string[];
}

export function clusterByTag(
  entries: readonly MemoryEntry[],
  minSize: number,
  maxClusters: number,
): TagCluster[] {
  if (maxClusters <= 0 || entries.length < minSize) return [];
  const holders = new Map<string, { tag: string; workingDir: string | null; ids: number[] }>();
  for (const entry of entries) {
    for (const tag of new Set(entry.tags.map(normalizeClusteringTag))) {
      if (!isTopicTag(tag)) continue;
      const key = JSON.stringify([tag, entry.workingDir]);
      const group = holders.get(key);
      if (group) group.ids.push(entry.id);
      else holders.set(key, { tag, workingDir: entry.workingDir, ids: [entry.id] });
    }
  }
  const groups = [...holders.values()]
    .filter((group) => group.ids.length >= minSize)
    .sort((a, b) => {
      const diff = a.ids.length - b.ids.length;
      if (diff !== 0) return diff;
      if (a.tag !== b.tag) return a.tag < b.tag ? -1 : 1;
      if (a.workingDir === b.workingDir) return 0;
      if (a.workingDir === null) return -1;
      if (b.workingDir === null) return 1;
      return a.workingDir < b.workingDir ? -1 : 1;
    });
  const used = new Set<number>();
  const clusters: TagCluster[] = [];
  for (const group of groups) {
    if (clusters.length >= maxClusters) break;
    const free = group.ids
      .filter((id) => !used.has(id))
      .sort((a, b) => a - b);
    if (free.length < minSize) continue;
    const members = free.slice(0, TAG_CLUSTER_MAX_MEMBERS);
    for (const id of members) used.add(id);
    clusters.push({ members, sharedTags: [group.tag] });
  }
  return clusters;
}

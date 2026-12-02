import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  addDiffStat,
  diffStatOfResult,
  rebaseDiffStats,
  sumDiffStats,
  readDiffStats,
  projectDiffStats,
} from "./worker-diffstats.js";

describe("worker diffstats (ATO-1700)", () => {
  it("reads an ok write/edit's diffstat with its path, and nothing else", () => {
    const details = { path: "/w/a.ts", diffstat: { added: 3, removed: 1 } };
    expect(diffStatOfResult({ tool: "os.fs.edit", status: "ok", details })).toEqual({
      path: "/w/a.ts",
      added: 3,
      removed: 1,
    });
    expect(diffStatOfResult({ tool: "os.fs.write", status: "ok", details })).not.toBeNull();
    expect(diffStatOfResult({ tool: "os.fs.edit", status: "error", details })).toBeNull();
    expect(diffStatOfResult({ tool: "os.shell.run", status: "ok", details })).toBeNull();
    expect(diffStatOfResult({ tool: "os.fs.edit", status: "ok" })).toBeNull();
    expect(
      diffStatOfResult({ tool: "os.fs.edit", status: "ok", details: { path: "", diffstat: { added: 1, removed: 0 } } }),
    ).toBeNull();
    expect(
      diffStatOfResult({ tool: "os.fs.edit", status: "ok", details: { path: "/a", diffstat: { added: -1, removed: 0 } } }),
    ).toBeNull();
    expect(
      diffStatOfResult({ tool: "os.fs.edit", status: "ok", details: { path: "/a", diffstat: { added: 1.5, removed: 0 } } }),
    ).toBeNull();
  });

  it("two workers editing one file give one row with the sum", () => {
    const total = sumDiffStats([
      { diffstats: [{ path: "/w/a.ts", added: 3, removed: 1 }, { path: "/w/b.md", added: 4, removed: 0 }] },
      {},
      { diffstats: [{ path: "/w/a.ts", added: 2, removed: 2 }] },
    ]);
    expect(total).toEqual([
      { path: "/w/a.ts", added: 5, removed: 3 },
      { path: "/w/b.md", added: 4, removed: 0 },
    ]);
  });

  it("adds without changing the list it was given", () => {
    const before = [{ path: "/w/a.ts", added: 1, removed: 0 }];
    const after = addDiffStat(before, { path: "/w/a.ts", added: 1, removed: 1 });
    expect(after).toEqual([{ path: "/w/a.ts", added: 2, removed: 1 }]);
    expect(before).toEqual([{ path: "/w/a.ts", added: 1, removed: 0 }]);
  });

  it("rebases workspace paths to the folder and drops what the merge did not write", () => {
    const ws = join("/tmp", "run", "t0-one");
    const real = join("/home", "me", "project");
    const out = rebaseDiffStats(
      [
        { path: join(ws, "src", "a.ts"), added: 2, removed: 1 },
        { path: join(ws, "conflict.ts"), added: 1, removed: 0 },
        { path: join("/tmp", "run", "t1-two", "b.ts"), added: 1, removed: 0 },
        { path: ws, added: 0, removed: 0 },
      ],
      ws,
      real,
      [join("src", "a.ts"), join("src", "removed.ts")],
    );
    expect(out).toEqual([{ path: join(real, "src", "a.ts"), added: 2, removed: 1 }]);
  });
});

describe("observation metadata bounds", () => {
  it("drops malformed counters and multi-line path labels", () => {
    expect(readDiffStats([
      { path: "notes.txt", added: Number.MAX_SAFE_INTEGER + 1, removed: 0 },
      { path: "a\nb", added: 1, removed: 0 },
      { path: "x".repeat(4097), added: 2, removed: 0 },
    ])).toEqual([]);
  });

  it("caps the number of retained paths and preserves only count fields", () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ path: `f${i}`, added: 1, removed: 0, text: "private fixture" }));
    expect(readDiffStats(rows)).toHaveLength(256);
    expect(readDiffStats(rows)[0]).toEqual({ path: "f0", added: 1, removed: 0 });
  });
});


it("projects only existing project-relative files whose labels survive masking", () => {
  const root = mkdtempSync(join(tmpdir(), "fusion-stats-scope-"));
  const outside = mkdtempSync(join(tmpdir(), "fusion-stats-other-"));
  const secret = "sample-value-for-file-masking";
  try {
    for (const path of [join(root, "safe.md"), join(root, secret), join(outside, "other.md")]) writeFileSync(path, "fixture");
    const paths = [join(root, "safe.md"), join(root, secret), join(outside, "other.md"), join(root, "missing.md")];
    const stats = paths.map(path => ({ path, added: 2, removed: 1 }));
    expect(projectDiffStats(stats, root, [{ label: "fixture", value: secret, exact: true }]))
      .toEqual([{ path: "safe.md", added: 2, removed: 1 }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

it("omits an observation when its canonical project-relative name changes before projection", () => {
  const root = resolve("fixture-project");
  const source = join(root, "first", "file.ts");
  const target = join(root, "other", "file.ts");
  const canonical = vi.spyOn(realpathSync, "native");
  try {
    canonical.mockReturnValueOnce(root).mockReturnValueOnce(source);
    const captured = projectDiffStats([{ path: source, added: 5, removed: 1 }], root, []);
    expect(captured).toEqual([{ path: "first/file.ts", added: 5, removed: 1 }]);
    canonical.mockReturnValueOnce(root).mockReturnValueOnce(target);
    expect(projectDiffStats(captured, root, [])).toEqual([]);
  } finally { canonical.mockRestore(); }
});

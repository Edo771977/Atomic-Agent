import { describe, expect, it } from "vitest";
import { capBatchSummaries, fairShare } from "./batch-summary-cap.js";

const file = (name: string, lines: number) =>
  Array.from(
    { length: lines },
    (_, i) => `// ${name} line ${i + 1} ${"x".repeat(30)}`,
  ).join("\n");

describe("capBatchSummaries", () => {
  it("returns summaries untouched when the batch fits", () => {
    const results = [
      { tool: "os.fs.list", summary: "a" },
      { tool: "os.fs.read", summary: "b" },
    ];
    expect(capBatchSummaries(results, [{}, {}], 1_000)).toEqual(["a", "b"]);
  });

  it("never erases a result: every file read keeps its head and the offset of the rest", () => {
    const names = ["main.js", "ship.js", "asteroids.js", "hud.js", "scene.js"];
    const results = names.map((n) => ({
      tool: "os.fs.read",
      summary: file(n, 110),
    }));
    const calls = names.map((n) => ({ args: { path: `js/${n}` } }));

    const out = capBatchSummaries(results, calls, 16_000);

    expect(out.reduce((acc, s) => acc + s.length, 0)).toBeLessThanOrEqual(
      16_000,
    );
    expect(out).not.toContain("[truncated]");
    out.forEach((s, i) => {
      expect(s.startsWith(`// ${names[i]} line 1 `)).toBe(true);
      const hint = /prompt shows the first (\d+) lines[^\]]*offset: (\d+)/.exec(
        s,
      );
      expect(hint).not.toBeNull();
      expect(Number(hint![2])).toBe(Number(hint![1]) + 1);
    });
  });

  it("lets short results keep their full text and clips only the one over its share", () => {
    const out = capBatchSummaries(
      [
        { tool: "os.fs.list", summary: "a".repeat(500) },
        { tool: "os.shell.run", summary: "b".repeat(500) },
        { tool: "os.shell.run", summary: "y".repeat(20_000) },
      ],
      [{}, {}, {}],
      4_000,
    );
    expect(out[0]).toBe("a".repeat(500));
    expect(out[1]).toBe("b".repeat(500));
    expect(out[2]!.length).toBeLessThanOrEqual(3_000);
    expect(out[2]).toContain(
      "more chars not shown: this step's results share a 4000-char budget",
    );
  });

  it("points the clip marker at both levers, not just the number of calls", () => {
    const out = capBatchSummaries(
      [{ tool: "os.fs.list", summary: "y".repeat(20_000) }],
      [{ args: { path: "src" } }],
      4_000,
    );
    // A lone listing call cannot "ask for less per step" — it is already
    // one call. The marker has to name the call's own bound as well.
    expect(out[0]).toContain("fewer calls per step");
    expect(out[0]).toContain("narrow this call");
    expect(out[0]).not.toContain("Ask for less per step");
  });

  it("names no argument, because each tool spells its bound differently", () => {
    // `os.fs.list` bounds itself with `maxEntries`, `os.fs.grep` with
    // `headLimit`, `os.fs.glob` with `limit`, and `os.shell.run` with
    // nothing at all. A marker that named one of those would send most
    // callers back with an argument their tool silently ignores, which is
    // the same dead end as the wording this replaced.
    const tools = ["os.fs.list", "os.fs.grep", "os.shell.run", "os.fs.glob"];
    const out = capBatchSummaries(
      tools.map((tool) => ({ tool, summary: "y".repeat(20_000) })),
      tools.map(() => ({})),
      4_000,
    );
    out.forEach((s) => {
      expect(s).toContain("narrow this call");
      expect(s).not.toContain("`limit`");
      expect(s).not.toContain("maxEntries");
      expect(s).not.toContain("headLimit");
    });
  });

  // Guards the reservation invariant rather than the wording above: it
  // holds for any marker length, so it passes on `main` too. It is here
  // because this change is what makes the marker long enough for a
  // regression in `keep` to start costing real content.
  it("reserves room for the marker, so a clipped result still fits its share", () => {
    const out = capBatchSummaries(
      [
        { tool: "os.shell.run", summary: "y".repeat(20_000) },
        { tool: "os.shell.run", summary: "z".repeat(20_000) },
      ],
      [{}, {}],
      4_000,
    );
    out.forEach((s) => {
      expect(s.length).toBeLessThanOrEqual(2_000);
      const shown = /^[yz]+/.exec(s)![0].length;
      const hidden = Number(/… \[(\d+) more chars not shown/.exec(s)![1]);
      expect(shown + hidden).toBe(20_000);
    });
  });

  it("names the offset after the range a read started at", () => {
    const out = capBatchSummaries(
      [
        { tool: "os.fs.read", summary: file("a", 200) },
        { tool: "os.fs.read", summary: file("b", 200) },
      ],
      [{ args: { path: "a", offset: 50 } }, { args: { path: "b" } }],
      4_000,
    );
    const shown = Number(/prompt shows the first (\d+) lines/.exec(out[0]!)![1]);
    expect(out[0]).toContain(`offset: ${50 + shown}`);
  });
});

describe("fairShare", () => {
  it("splits evenly among results over the share and passes unused room on", () => {
    expect(fairShare([5_000, 5_000, 5_000, 5_000], 16_000)).toBe(4_000);
    expect(fairShare([1_000, 10_000, 10_000], 16_000)).toBe(7_500);
  });

  it("does not go below the minimum share for very wide batches", () => {
    expect(fairShare(Array<number>(40).fill(5_000), 16_000)).toBe(600);
  });
});

describe("document continuation in a local batch", () => {
  const project = (format: string, summary: string, details: Record<string, unknown> = {}, args = {}) => capBatchSummaries(
    [{ tool: "os.fs.read_document", summary, details: { format, offset: 0, ...details } }], [{ args }], 1000)[0]!;
  it.each([["epub", "chapter"], ["mbox", "message"], ["pptx", "slide"], ["odp", "slide"], ["pdf", "page"]])(
    "resumes inside a partial %s unit before advancing pages", (format, unit) => {
      const first = "--- " + unit + " 7 ---\n" + "a".repeat(500);
      const text = first + (format === "pptx" ? "" : "\n") + "--- " + unit + " 8 ---\n" + "b".repeat(700);
      const details = { pagesExtracted: [7, 8], pageCount: 12 };
      const shown = project(format, text, details, { pagesFrom: 7 });
      expect(shown.startsWith(first)).toBe(true);
      const [part, call] = shown.split("\n… [truncated] ");
      expect(part).toBe(text.slice(0, part!.length));
      expect(JSON.parse(call!)).toEqual({ tool: "os.fs.read_document", args: { format, pagesFrom: 7, offset: part!.length } });
      expect(shown.length).toBeLessThanOrEqual(1000);
    });

  it("does not skip a partial first page, forged divider, missing page or separator-free range", () => {
    const details = { pagesExtracted: [1, 2], pageCount: 3 };
    const text = "--- page 1 ---\n" + "a".repeat(1400) + "\n--- page 2 ---\nrest";
    for (const body of [project("pdf", text, details),
      project("pdf", "--- page 1 ---\n--- page 2 ---\n" + text, details),
      project("pdf", text, { ...details, pagesExtracted: [1, 3] }),
      project("pdf", text, details, { pageSeparators: false })]) {
      expect(body).toMatch(/truncated/i);
      expect(body).toMatch(/"offset":\d+/);
      expect(body).not.toContain("pagesFrom");
    }
    expect(project("pdf", "done", { ...details, pagesExtracted: [1, 3] })).toMatch(/missed a page/i);
  });

  it("uses a MIME continuation only when the visible part is complete", () => {
    const details = { truncated: true, warnings: ["MIME text budget exhausted at part 3; further text was skipped. Use pagesFrom=3 to resume."] };
    expect(project("eml", "parts 1 and 2", details)).toContain('"pagesFrom":3');
    expect(project("eml", "body".repeat(800), details)).not.toContain('"pagesFrom":3');
  });

  it("continues after complete pages limited at extraction and never treats sheets as pages", () => {
    expect(project("pdf", "--- page 1 ---\nshort", { pagesExtracted: [1], pageCount: 200 })).toContain('"pagesFrom":2');
    for (const format of ["html", "docx", "rtf", "odt", "doc", "xlsx", "ods"]) {
      const shown = project(format, "a".repeat(1500), { pagesExtracted: [1], sheetCount: 4 });
      expect(shown).toMatch(/truncated/i);
      expect(shown).not.toContain("pagesFrom");
    }
  });
});

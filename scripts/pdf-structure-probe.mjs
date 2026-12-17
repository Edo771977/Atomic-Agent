// Standalone counterexample for the pinned API. No paths or external PDF input.
import assert from "node:assert/strict";
import { fixtures, sentinel } from "./pdf-fixtures.mjs";

if (process.env.ATOMIC_AGENT_PDF_PROBE !== "1") process.exit(2);

// Edit only known bytes of the generator, preserving all other offsets.
function change(bytes, before, after) {
  const at = bytes.indexOf(before);
  assert(at >= 0 && at === bytes.lastIndexOf(before) && before.length === after.length);
  const copy = Buffer.from(bytes);
  copy.write(after, at, "ascii");
  return copy;
}

async function probe() {
  const { getDocument, version } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  assert.equal(version, "4.10.38");
  for (const worker of [await import("pdfjs-dist/build/pdf.worker.mjs"),
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs")]) {
    assert.deepEqual(Object.keys(worker), ["WorkerMessageHandler"]);
  }
  const { cases } = await fixtures(1);
  const { scan, lie } = cases;
  const offset = String(scan.lastIndexOf("\nxref\n") + 1);
  assert(Number(offset) > 1);
  const inputs = {
    ...cases,
    wrongParent: change(scan, "/Parent 2", "/Parent 1"),
    wrongCount: change(scan, "/Count 1", "/Count 2"),
    duplicate: change(lie, "3 0 R 7 0 R", "3 0 R 3 0 R"),
    missingType: change(scan, "/Type /Page ", "/Test /Page "),
    badXref: change(scan, "startxref\n" + offset, "startxref\n" + "1".padStart(offset.length, "0")),
  };
  const counts = {};
  for (const [name, bytes] of Object.entries(inputs)) {
    assert(bytes.length < 65536 && bytes.includes(sentinel));
    let apparentSingle = 0, rejected = 0, reindexed = 0;
    for (let round = 0; round < 20; round++) {
      // Diagnostic only. Do not relay parser messages or use logs for admission.
      const log = console.log;
      let recovered = false;
      console.log = message => {
        if (message === "Warning: Indexing all PDF objects") recovered = true;
      };
      try {
        const task = getDocument({ data: Uint8Array.from(bytes), stopAtErrors: true,
          disableFontFace: true, useSystemFonts: false, isEvalSupported: false,
          enableXfa: false, verbosity: 1 });
        try {
          const doc = await task.promise;
          const page = await doc.getPage(1);
          if (doc.numPages === 1 && page.pageNumber === 1) apparentSingle++;
        } catch {
          rejected++;
        } finally {
          await task.destroy();
        }
      } finally {
        console.log = log;
      }
      if (recovered) reindexed++;
    }
    counts[name] = { apparentSingle, rejected, reindexed };
  }
  const summary = JSON.stringify(counts);
  assert(!summary.includes(sentinel));
  console.log(summary);
  assert.equal(counts.scan.apparentSingle, 20);
  assert.deepEqual(counts.pair, { apparentSingle: 0, rejected: 0, reindexed: 0 });
  // Deliberately red on 4.10.38. Never interpret a green run as structural proof.
  const invalid = ["lie", "wrongParent", "wrongCount", "duplicate", "missingType", "badXref"];
  if (invalid.some(name => counts[name].apparentSingle > 0)) process.exitCode = 1;
}

probe().catch(() => {
  console.error("PDF fixture probe unavailable");
  process.exitCode = 2;
});

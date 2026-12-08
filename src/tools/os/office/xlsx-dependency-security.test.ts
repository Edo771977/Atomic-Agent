import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import JSZip from "jszip";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);
const excelRequire = createRequire(require.resolve("exceljs/package.json"));
type Options = { path: string; getWriter: (entry: {path: string}) => Writable };
const unzipper = excelRequire("unzipper") as {
  Extract: (options: Options) => Writable & { promise: () => Promise<void> };
  Open: { buffer: (data: Buffer) => Promise<{ extract: (options: Options) => Promise<void> }> };
};

it.each(["stream", "directory"])("blocks sibling-prefix Zip Slip in ExcelJS's unzipper %s validator using an in-memory writer", async mode => {
  const zip = new JSZip();
  zip.file("inside.txt", "inert fixture", { createFolders: false });
  zip.file("../destination-other/escaped.txt", "inert fixture", { createFolders: false });
  zip.file("../../elsewhere.txt", "inert fixture", { createFolders: false });
  const data = await zip.generateAsync({ type: "nodebuffer" });
  const destination = join(tmpdir(), "destination");
  const writes: string[] = [];
  const options = { path: destination, getWriter: ({path}: {path: string}) => {
    writes.push(path);
    return new Writable({ write(_chunk, _encoding, done) { done(); } });
  } };
  // No archive entry can reach the filesystem: both validators use this writer.
  if (mode === "directory") await (await unzipper.Open.buffer(data)).extract(options);
  else { const stream = unzipper.Extract(options); const done = stream.promise(); stream.end(data); await done; }
  expect(writes).toEqual([join(destination, "inside.txt")]);
});

it("keeps archiver-utils sync glob expansion compatible and honors absolute ignores in a root containing braces", () => {
  const base = mkdtempSync(join(tmpdir(), "archiver-{7,8}-"));
  const archiverRequire = createRequire(excelRequire.resolve("archiver-utils/package.json"));
  const utils = archiverRequire("./index.js") as {file: {expand: (options: unknown, pattern: string) => string[]}};
  try {
    writeFileSync(join(base, "skip.log"), "inert");
    writeFileSync(join(base, "keep.log"), "inert");
    expect(utils.file.expand({cwd: base, root: base, ignore: ["/skip.log"]}, "*.log").sort()).toEqual(["keep.log"]);
  } finally { rmSync(base, {recursive: true, force: true}); }
});

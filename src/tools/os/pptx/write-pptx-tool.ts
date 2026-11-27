import { lstat, mkdir, open, realpath, rename, rm, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { recordOfficePublication } from "../office/office-publication.js";
import { basename, dirname, join } from "node:path";
import { compressToolResult } from "../../../compressor/result-compressor.js";
import type { ToolDefinition } from "../../tool-registry.js";
import { resolveUserPath } from "../expand-home.js";
import {
  checkInputReplacement,
  refuseInputReplacement,
} from "../fs/fs-input-guard.js";
import {
  formatBytes,
  readPriorFile,
  type PriorFile,
} from "../fs/fs-replace-guard.js";
import { RESTORE_MAX_BYTES, type FileRestoreStore } from "../fs/fs-restore-store.js";
import {
  requireFsApproval,
  type FsDangerousToolOptions,
} from "../fs/fs-require-approval.js";
import { buildPptx, type BuildPptxResult, type PptxImageInput } from "./pptx-build.js";
import { OS_FS_WRITE_PPTX_CONTRACT } from "./pptx-contract.js";
import { MAX_IMAGE_BYTES, sniffImage } from "./pptx-image.js";
import { slideReporter, type PptxProgressUpdate } from "./pptx-slide-progress.js";
import { parseDeckSpec, type PptxDeckSpec } from "./pptx-spec.js";
import { MAX_DECK_IMAGE_BYTES } from "./pptx-budget.js";

const TOOL = OS_FS_WRITE_PPTX_CONTRACT.name;

/**
 * The option bag `os.fs.write` gets (`fsMutation` in `registerOsTools`),
 * plus ATO-2444's `onProgress`: each slide as it is laid out, before the
 * approval prompt, sent by the runtime as the agent's `tool_progress`.
 */
export type OsFsWritePptxOptions = FsDangerousToolOptions & {
  onProgress?: (sessionId: string, update: PptxProgressUpdate) => void;
};

/**
 * `os.fs.write_pptx`: a deck from a slide list, written in-process
 * (JSZip, no Python, no pandoc). Everything that can fail — the spec,
 * each picture, an existing target — fails before the operator is
 * asked, so an approval is never spent on a write that cannot happen.
 * The write itself rides the same approval funnel as `os.fs.write`.
 */
export function buildOsFsWritePptxTool(options: OsFsWritePptxOptions): ToolDefinition {
  return {
    name: TOOL,
    description: OS_FS_WRITE_PPTX_CONTRACT.description,
    readonly: OS_FS_WRITE_PPTX_CONTRACT.readonly,
    async run(rawArgs, ctx) {
      ctx.signal.throwIfAborted();
      const spec = parseDeckSpec(rawArgs);
      const onSlide = slideReporter(options.onProgress, ctx.sessionId, spec, Date.now());
      const absolute = resolveUserPath(spec.path, ctx.workingDir);
      const exists = await targetExists(absolute);
      if (exists && !spec.overwrite) {
        throw new Error(
          `${TOOL}: ${spec.path} already exists; pass overwrite: true to replace it, or pick another path`,
        );
      }
      const destination = await destinationVersion(absolute);
      // A deck the request names as an input (or a fan-out declared) is
      // not replaced, whatever `overwrite` says: the same rule, and the
      // same refusal, as `os.fs.write` (F51, ATO-851). Decided before the
      // operator is asked, so no prompt is raised for a write that will
      // not run.
      const prior = exists ? binaryPrior(await readPriorFile(absolute)) : null;
      if (prior !== null) {
        const refused = await checkInputReplacement({
          store: options.restore,
          sessionId: ctx.sessionId,
          absolute,
          display: spec.path,
          prior,
          after: "",
          request: options.resolveOriginalRequest?.(ctx.sessionId),
          previousReply: options.resolvePreviousReply?.(ctx.sessionId),
          declaredInputs: options.declaredInputs?.inputsOf(ctx.sessionId),
          overwrite: spec.overwrite,
        });
        if (refused !== null) return refuseInputReplacement(TOOL, refused);
      }
      const images = await loadImages(spec, ctx.workingDir, ctx.signal);
      const built = await buildPptx({ spec, images, signal: ctx.signal, ...(onSlide === undefined ? {} : { onSlide }) });

      await requireFsApproval(
        options,
        {
          kind: "write",
          paths: [absolute],
          sessionId: ctx.sessionId,
          tool: TOOL,
          reason: `${exists ? "replace" : "create"} a ${built.slideCount}-slide PowerPoint deck at ${absolute}`,
          preview: outline(spec, built.layouts),
          affectedResources: [absolute],
          // Replacing a deck is a whole-file replace: a no to it holds
          // for the rest of the turn, like `os.fs.write`'s.
          targetPaths: exists ? [absolute] : [],
          workingDir: ctx.workingDir,
          ...(options.trustConfigPaths === undefined
            ? {}
            : { trustConfigPaths: options.trustConfigPaths }),
        },
        ctx.signal,
      );

      ctx.signal.throwIfAborted();
      await checkDestinationVersion(absolute, destination);

      // Re-read the unchanged approved file for the restore copy. A save
      // or replacement while the prompt was pending requires a fresh call.
      const replacing = exists ? binaryPrior(await readPriorFile(absolute)) : null;
      await mkdir(dirname(absolute), { recursive: true });
      // Written beside the target and renamed into place, so a reader
      // (or a crash) never sees half a zip under the real name.
      const temp = join(dirname(absolute), `.${basename(absolute)}.${randomUUID()}.tmp`);
      let temporaryOwned = false;
      try {
        await checkDestinationVersion(absolute, destination);
        // Exclusive creation never follows/clobbers another call's temporary file.
        const handle = await open(temp, "wx", 0o600);
        temporaryOwned = true;
        try { await handle.writeFile(built.data, { signal: ctx.signal }); }
        finally { await handle.close(); }
        ctx.signal.throwIfAborted();
        await checkDestinationVersion(absolute, destination);
        ctx.signal.throwIfAborted();
        // Keep the existing adjacent-temp + rename publication; no hard-link
        // capability is required from the destination filesystem.
        await rename(temp, absolute);
        temporaryOwned = false; // Publication transferred this file; its old name may already be reused.
      } finally {
        if (temporaryOwned) await rm(temp, { force: true });
      }
      const restoreNote =
        replacing === null
          ? await noteCreated(options.restore, ctx.sessionId, absolute)
          : await saveRestoreCopy(options.restore, {
              sessionId: ctx.sessionId,
              workingDir: ctx.workingDir,
              absolute,
              display: spec.path,
              prior: replacing,
            });

      const moved = built.layouts.reduce((sum, slide) => sum + slide.moved, 0);
      const parts = [
        `${built.slideCount} slide${built.slideCount === 1 ? "" : "s"}`,
        `${built.notesCount} with speaker notes`,
        `${built.imageCount} picture${built.imageCount === 1 ? "" : "s"}`,
        ...(built.tableCount > 0 ? [`${built.tableCount} table${built.tableCount === 1 ? "" : "s"}`] : []),
        ...(built.chartCount > 0 ? [`${built.chartCount} chart${built.chartCount === 1 ? "" : "s"}`] : []),
        ...(moved > 0 ? [`${moved} bullet${moved === 1 ? "" : "s"} moved to speaker notes to fit`] : []),
        `theme ${spec.theme}`,
      ];
      return recordOfficePublication(compressToolResult({
        tool: TOOL,
        status: "ok",
        output: `${restoreNote === null ? "" : `${restoreNote.note}\n`}${exists ? "Replaced" : "Created"} ${absolute} (${parts.join(", ")}). Open it in PowerPoint, Keynote or LibreOffice to edit; read it back with os.fs.read_document.\n${outline(spec, built.layouts)}`,
        details: {
          path: absolute,
          slides: built.slideCount,
          notes: built.notesCount,
          images: built.imageCount,
          tables: built.tableCount,
          charts: built.chartCount,
          bytes: built.data.length,
          theme: spec.theme,
          layouts: built.layouts.map((slide) => slide.layout),
          movedToNotes: moved,
          replaced: exists,
          // ATO-2518: what is on disk now, read after the prompt, for the chat's "Changed files" row.
          change: replacing === null ? "created" : "updated",
          ...(restoreNote === null ? {} : { restoreCopy: restoreNote.saved }),
        },
      }), ctx, absolute, replacing === null ? "created" : "updated");
    },
  };
}

/**
 * A deck is a zip, so its "lines" mean nothing: the counts in a refusal
 * or a note are bytes (`31.2 KB → …`), the way a file too large to read
 * is reported.
 */
function binaryPrior(prior: PriorFile | null): PriorFile | null {
  return prior === null ? null : { ...prior, lines: null, firstLine: null };
}

/** Remember that this session created the deck, so replacing it later is not a loss. Best effort. */
async function noteCreated(
  store: FileRestoreStore | undefined,
  sessionId: string,
  absolute: string,
): Promise<null> {
  if (store !== undefined) {
    try {
      await store.recordCreated(sessionId, absolute);
    } catch {
      // The deck already landed; a missing manifest entry only means a
      // later replacement keeps a copy it did not need.
    }
  }
  return null;
}

/**
 * Keep the replaced deck's previous bytes in the restore store, as
 * `os.fs.write` does for a user's file (`guardReplacedFile`), so
 * `os.fs.restore` brings it back. Not for a deck this session created,
 * an empty file, or without a store. Returns the line the result leads
 * with and whether the copy was kept, or null when nothing is claimed.
 */
async function saveRestoreCopy(
  store: FileRestoreStore | undefined,
  input: {
    sessionId: string;
    workingDir: string;
    absolute: string;
    display: string;
    prior: PriorFile;
  },
): Promise<{ note: string; saved: boolean } | null> {
  const { prior } = input;
  if (store === undefined || prior.bytes === 0) return null;
  if (await store.wasCreated(input.sessionId, input.absolute)) return null;
  const head = `replaced the user's file \`${input.display}\` (${formatBytes(prior.bytes)})`;
  if (prior.content === null || prior.bytes > RESTORE_MAX_BYTES) {
    return {
      note: `⚠ ${head}; the previous content was too large to save (over ${formatBytes(RESTORE_MAX_BYTES)})`,
      saved: false,
    };
  }
  try {
    await store.saveCopy(input.workingDir, input.absolute, prior.content, {
      tool: TOOL,
      lines: 0,
      sessionId: input.sessionId,
    });
  } catch (err) {
    return {
      note: `⚠ ${head}; the previous content could not be saved: ${(err as Error).message}`,
      saved: false,
    };
  }
  return {
    note: `${head}; the previous content is saved — \`os.fs.restore ${JSON.stringify({ path: input.display })}\` brings it back`,
    saved: true,
  };
}

async function targetExists(absolute: string): Promise<boolean> {
  try {
    const info = await stat(absolute);
    if (info.isDirectory()) {
      throw new Error(`${TOOL}: ${absolute} is a folder; give a file path ending in .pptx`);
    }
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}

async function resolvedParent(path: string): Promise<string> {
  try { return await realpath(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(path) === path) throw error;
    return join(await resolvedParent(dirname(path)), basename(path));
  }
}

/** Approval covers the original directory and file identity, not a later link/replace. */
async function destinationVersion(path: string): Promise<string> {
  const parent = await resolvedParent(dirname(path));
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink > 1) {
      throw new Error(`${TOOL}: linked or non-regular destination`);
    }
    return JSON.stringify([parent, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return JSON.stringify([parent, null]);
  }
}

async function checkDestinationVersion(path: string, version: string): Promise<void> {
  if (await destinationVersion(path) !== version) throw new Error(`${TOOL}: destination changed while approval or writing was pending; retry`);
}

async function loadImages(
  spec: PptxDeckSpec,
  workingDir: string,
  signal: AbortSignal,
): Promise<Map<number, PptxImageInput>> {
  const images = new Map<number, PptxImageInput>();
  let total = 0;
  for (const [index, slide] of spec.slides.entries()) {
    signal.throwIfAborted();
    if (slide.image === undefined) continue;
    const where = `slides[${index}].image`;
    const path = resolveUserPath(slide.image, workingDir);
    let size: number;
    try {
      const info = await stat(path);
      if (!info.isFile()) throw new Error("not a file");
      size = info.size;
    } catch {
      throw new Error(`${TOOL}: ${where}: no picture at ${slide.image}`);
    }
    if (size > MAX_IMAGE_BYTES) {
      throw new Error(
        `${TOOL}: ${where}: ${slide.image} is larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB`,
      );
    }
    if (total + size > MAX_DECK_IMAGE_BYTES) throw new Error(`${TOOL}: aggregate image byte budget exceeds 32 MiB`);
    // Bound the read itself, including a file which grows after the stat.
    const handle = await open(path, "r");
    let data: Buffer;
    try {
      const buffer = Buffer.alloc(size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        signal.throwIfAborted();
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (offset !== size) throw new Error(`${TOOL}: ${where}: picture changed while reading; retry`);
      data = buffer.subarray(0, offset);
    } finally { await handle.close(); }
    total += data.length;
    const info = sniffImage(data);
    if (info === null) {
      throw new Error(
        `${TOOL}: ${where}: ${slide.image} is not a PNG, JPEG or GIF picture (convert it first)`,
      );
    }
    images.set(index, { data, info, name: basename(path) });
  }
  return images;
}

/** The deck as the operator sees it in the approval prompt and the model in the result, with each slide's layout. */
function outline(spec: PptxDeckSpec, layouts: BuildPptxResult["layouts"]): string {
  const lines = spec.slides.map((slide, i) => {
    const extras = [
      slide.bullets.length > 0 ? `${slide.bullets.length} bullets` : "",
      slide.image !== undefined ? "picture" : "",
      slide.table !== undefined ? `table ${slide.table.length}x${slide.table[0]?.length ?? 0}` : "",
      slide.chart !== undefined ? `${slide.chart.type} chart` : "",
      slide.notes !== undefined ? "notes" : "",
    ].filter((part) => part.length > 0);
    const laid = layouts[i];
    const layout =
      laid === undefined
        ? ""
        : ` [${laid.layout}${laid.moved > 0 ? `, ${laid.moved} bullet${laid.moved === 1 ? "" : "s"} moved to notes` : ""}]`;
    return `${i + 1}. ${slide.title}${extras.length > 0 ? ` (${extras.join(", ")})` : ""}${layout}`;
  });
  const shown = lines.slice(0, 30);
  if (lines.length > shown.length) shown.push(`… and ${lines.length - shown.length} more`);
  return shown.join("\n");
}

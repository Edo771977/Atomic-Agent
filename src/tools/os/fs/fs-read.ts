import { OS_FS_READ_CONTRACT, parseReadArgs } from "./fs-read-contract.js";
import { realpath, stat } from "node:fs/promises";
import { knownSecretsFromEnv, maskSecrets } from "../../../error-reporting/secret-detector.js";
import { resolveUserPath } from "../expand-home.js";
import { READ_COVERAGE_DETAIL_KEY, type ReadCoverageDetail } from "./fs-read-coverage.js";
import { continuationVersions } from "./fs-read-freshness.js";
import { scanFile } from "./fs-read-scan.js";
import { readPage } from "./fs-read-page.js";
import { notARegularFileMessage } from "./fs-read-not-a-file.js";
import { orMissing } from "./fs-missing-path.js";
import type { ToolDefinition } from "../../tool-registry.js";

export const osFsReadTool: ToolDefinition = {
  name: OS_FS_READ_CONTRACT.name,
  description: OS_FS_READ_CONTRACT.description,
  readonly: OS_FS_READ_CONTRACT.readonly,
  async run(rawArgs, ctx) {
    const args = parseReadArgs(rawArgs);
    const absolute = resolveUserPath(args.path, ctx.workingDir);
    const info = await orMissing("os.fs.read", absolute, ctx, () => stat(absolute));
    if ("missing" in info) return info.missing;
    if (!info.isFile()) throw new Error(notARegularFileMessage(absolute, info));
    const canonical = await realpath(absolute).catch(() => absolute);
    const versions = continuationVersions(ctx.documentScope ?? ctx.fileVersions ?? ctx);
    const previous = args.offset === undefined ? undefined : versions.get(canonical);
    const { source, version, partial, changed, stable } =
      await scanFile(absolute, info, (args.offset ?? 0) < 0, ctx.signal, previous);
    const mask = ctx.maskToolOutput ?? ((text: string) => maskSecrets(text, knownSecretsFromEnv()));
    const cloud = ctx.modelMode === "cloud";
    const page = await readPage(source, args, { cloud, changed, stable, partial, mask, signal: ctx.signal,
      registered: !!ctx.maskToolOutput, cap: cloud ? Infinity : ctx.readCharCap ?? 8000 });
    ctx.signal.throwIfAborted();
    versions.record(canonical, version);
    ctx.fileVersions?.record(canonical, version);
    const { first, total, count, summary, cut } = page;
    const numbered = args.lineNumbers;
    const end = first + count - 1;
    const byteCapped = version.size > args.maxBytes;
    const truncated = cut || end < total;
    // Without an absolute line number (suffix scan) never guess a span.
    const coverage: ReadCoverageDetail = {
      path: mask(canonical), contentHash: version.contentHash, numbered,
      startLine: count ? first : 0, endLine: count ? end : 0,
      totalLines: partial ? 0 : total, truncated: byteCapped && first <= total && count > 0,
    };
    return {
      tool: "os.fs.read", status: "ok", summary, truncated: cut,
      details: {
        path: mask(absolute), size: version.size, truncated, bytesRead: version.hashedBytes,
        ...(partial && { totalUnknown: true }),
        ...(!version.position && { [READ_COVERAGE_DETAIL_KEY]: coverage }),
        ...((args.offset !== undefined || args.limit !== undefined) && {
          ...(!partial && { totalLines: total }),
          ...(!version.position && { startLine: total ? Math.min(first, total + 1) : 0, endLine: Math.min(total, end) }),
          returnedLines: count,
        }),
      },
    };
  },
};

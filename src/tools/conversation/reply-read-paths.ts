import { homedir } from "node:os";
import { basename, join } from "node:path";
import { isInside } from "../../approval/fanout-scope.js";
import { SECRET_HOME_PATHS } from "../../sandbox/os-sandbox.js";
import { resolveUserPath } from "../os/expand-home.js";
import { canonical } from "../read-scope/scratch-paths.js";

export const REPLY_ATTACHMENTS_MAX = 10;

/** Normalize and bound model input before probing any named path. */
export function replyAttachmentList(raw: unknown): string[] {
  if (raw == null) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  if (items.length > REPLY_ATTACHMENTS_MAX) {
    throw new Error(`reply: at most ${REPLY_ATTACHMENTS_MAX} attachments per reply (got ${items.length})`);
  }
  return items.map(value => {
    if (typeof value !== "string" || !value.trim()) throw new Error("reply: `attachments` must be an array of non-empty file paths");
    return value.trim();
  });
}

/** Freeze the destination before policy, taint and operator approval. */
export function resolveReplyReadPaths(args: Record<string, unknown>, cwd: string) {
  if (args.attachments == null) return undefined;
  const original = replyAttachmentList(args.attachments).map(path => resolveUserPath(path, cwd));
  return { args: { ...args, attachments: original.map(canonical) }, original };
}

/** Guests cannot approve a read grant outside their project or of a credential file. */
export function guestReplyPathRefused(paths: readonly string[], cwd: string, stateDir?: string): boolean {
  const root = canonical(cwd);
  const privateRoots = SECRET_HOME_PATHS.map(path => join(homedir(), path));
  if (stateDir) privateRoots.push(stateDir);
  return paths.some(value => {
    const path = resolveUserPath(value, cwd);
    const target = canonical(path);
    const dotenv = /^\.env(?:rc$|\.|$)/i;
    return (!isInside(cwd, path) && !isInside(root, path)) || !isInside(root, target) ||
      dotenv.test(basename(path)) || dotenv.test(basename(target)) ||
      privateRoots.some(folder => isInside(folder, path) || isInside(canonical(folder), target));
  });
}

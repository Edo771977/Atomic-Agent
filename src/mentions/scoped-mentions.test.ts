import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createScopedMentions } from "./scoped-mentions.js";

let base: string, root: string, outside: string;
beforeEach(() => { base = mkdtempSync(join(tmpdir(), "scoped-mentions-")); root = join(base, "work"); outside = join(base, "other"); mkdirSync(root); mkdirSync(outside); });
afterEach(() => rmSync(base, { recursive: true, force: true }));
const make = (extra = {}) => createScopedMentions({ roots: () => [root], protectedFiles: () => [], protectedFolders: () => [],
  mask: (text: string) => text.replaceAll("OPAQUE_PRIVATE_SECRET", "[masked]"), onRead: vi.fn(), onUntrusted: vi.fn(), offline: () => false, ...extra });
const expand = (text: string, extra = {}) => make(extra).expand(text, root, new AbortController().signal);
it("reads files/ranges and lists folders in a complete nonce frame", async () => {
  mkdirSync(join(root, "src")); writeFileSync(join(root, "src", "a.txt"), "first\nsecond\nthird");
  const out = await expand("@src/a.txt:2 @src/");
  expect(out).toContain("second"); expect(out).not.toContain("third");
  expect(out).toMatch(/<<<UNTRUSTED EXTERNAL CONTENT ([a-f0-9]{16})>>>/);
  expect(out).toMatch(/<<<END UNTRUSTED EXTERNAL CONTENT [a-f0-9]{16}>>>/);
});
it("never reads outside the current read roots", async () => {
  writeFileSync(join(outside, "private.txt"), "OUTSIDE_SENTINEL");
  expect(await expand("@../other/private.txt")).not.toContain("OUTSIDE_SENTINEL");
});
it("refuses a protected input file before observing or reading it", async () => {
  const path = join(root, "input.txt"); writeFileSync(path, "INPUT_SENTINEL");
  const onRead = vi.fn(); const out = await expand("@input.txt", { protectedFiles: () => [path], onRead });
  expect(out).not.toContain("INPUT_SENTINEL"); expect(onRead).not.toHaveBeenCalled();
});
it("refuses a file symlink or junction escaping the read scope", async () => {
  writeFileSync(join(outside, "private.txt"), "LINK_SENTINEL");
  symlinkSync(outside, join(root, "alias"), process.platform === "win32" ? "junction" : "dir");
  expect(await expand("@alias/private.txt @alias/")).not.toContain("LINK_SENTINEL");
});
it("rechecks protected inventories after a sign-in folder appears", async () => {
  const auth = join(root, "auth"), service = make({ protectedFolders: () => [auth] });
  mkdirSync(auth); writeFileSync(join(auth, "key"), "LATE_SECRET");
  expect(await service.expand("@auth/key", root, new AbortController().signal)).not.toContain("LATE_SECRET");
});
it("canonicalizes a protected inventory alias created after service construction", async () => {
  const auth = join(root, "auth"), alias = join(root, "sign-in");
  const service = make({ protectedFolders: () => [alias] });
  mkdirSync(auth); writeFileSync(join(auth, "key"), "ALIAS_SECRET");
  symlinkSync(auth, alias, process.platform === "win32" ? "junction" : "dir");
  expect(await service.expand("@auth/key", root, new AbortController().signal)).not.toContain("ALIAS_SECRET");
});
it("uses current roots rather than a cached authorization", async () => {
  writeFileSync(join(root, "a.txt"), "ROOT_SENTINEL"); let roots = [root];
  const service = make({ roots: () => roots }); roots = [outside];
  expect(await service.expand("@a.txt", root, new AbortController().signal)).not.toContain("ROOT_SENTINEL");
});
it("masks complete source text before a line range and byte cut", async () => {
  writeFileSync(join(root, "a.txt"), "a".repeat(900) + "OPAQUE_PRIVATE_SECRET" + "é".repeat(1000));
  const out = await expand("@a.txt", { limits: { entries: 8, entryBytes: 1200, totalBytes: 1800 } });
  expect(out).not.toContain("OPAQUE_PRIVATE"); expect(Buffer.byteLength(out)).toBeLessThan(2200);
  expect(out).toContain("<<<END UNTRUSTED");
});
it("bounds the number of entries and rejects oversized source files", async () => {
  for (let i=0;i<12;i++) writeFileSync(join(root, i+".txt"), "body");
  const onRead = vi.fn(); await expand(Array.from({ length: 12 }, (_, i) => "@"+i+".txt").join(" "), { onRead });
  expect(onRead).toHaveBeenCalledTimes(8);
  writeFileSync(join(root,"huge"), "x".repeat(1024*1024+1));
  expect(await expand("@huge")).not.toContain("x".repeat(100));
});
it("marks content as untrusted and denies on observation failure", async () => {
  writeFileSync(join(root,"a"), "TAINT_SENTINEL"); const onUntrusted = vi.fn();
  await expand("@a", { onUntrusted }); expect(onUntrusted).toHaveBeenCalled();
  expect(await expand("@a", { onRead: () => { throw Error("sensitive-detail"); } })).not.toContain("TAINT_SENTINEL");
});
it("does not reinterpret a refused local diff file as a git request", async () => {
  const path = join(root, "diff"); writeFileSync(path, "PRIVATE_DIFF"); const dispatch = vi.fn();
  await expand("@diff", { protectedFiles: () => [path], dispatch }); expect(dispatch).not.toHaveBeenCalled();
});
it("refuses offline URLs before guarded dispatch", async () => {
  const dispatch = vi.fn(); await expand("@https://public.test/", { offline: () => true, dispatch });
  expect(dispatch).not.toHaveBeenCalled();
});
it("uses only guarded git and web dispatch and never returns a refused redirect body", async () => {
  const dispatch = vi.fn(async (tool: string) => tool === "os.web.fetch" ? { status: "error", summary: "PRIVATE_REDIRECT_SENTINEL" } : { status: "ok", summary: "guarded-git-body", truncated: false });
  const out = await expand("@diff @git:2 @https://public.test/", { dispatch });
  expect(dispatch.mock.calls.map(c=>c[0])).toEqual(["os.git.diff", "os.git.log", "os.web.fetch"]);
  expect(out).toContain("guarded-git-body"); expect(out).not.toContain("PRIVATE_REDIRECT_SENTINEL");
});
it("refuses a truncated dispatch result rather than masking an already cut credential", async () => {
  const dispatch = vi.fn(async () => ({ status: "ok", summary: "PARTIAL_SECRET", truncated: true }));
  expect(await expand("@diff", { dispatch })).not.toContain("PARTIAL_SECRET");
});
it("fails closed without guarded dispatch and on cancellation", async () => {
  const service = make(); const signal = AbortSignal.abort();
  expect(await service.expand("@diff", root, signal)).not.toContain("UNTRUSTED");
  expect(await expand("@https://public.test/")).toContain("unavailable");
});

it("filters the TUI palette with the same dynamic protected inventory", async () => {
  writeFileSync(join(root, "input.txt"), "private"); writeFileSync(join(root, "safe.txt"), "safe");
  const service = make({ protectedFiles: () => [join(root, "input.txt")] });
  expect(await service.inventory(root, new AbortController().signal)).toEqual(["safe.txt"]);
});

it("protects directory entries in the shared file inventory too", async () => {
  const cache = join(root, "cache"); mkdirSync(cache); writeFileSync(join(cache,"tokens"), "TOKEN_CACHE_SENTINEL");
  expect(await expand("@cache/tokens", { protectedFiles: () => [cache + "/"] })).not.toContain("TOKEN_CACHE_SENTINEL");
});

it("gives the masker the entire source before any projection cut", async () => {
  const content = "a".repeat(1100) + "OPAQUE_PRIVATE_SECRET" + "b".repeat(1000);
  writeFileSync(join(root, "a.txt"), content);
  const mask = vi.fn((text: string) => text.replaceAll("OPAQUE_PRIVATE_SECRET", "[masked]"));
  await expand("@a.txt", { mask, limits: { entries: 8, entryBytes: 1200, totalBytes: 1800 } });
  expect(mask).toHaveBeenCalledWith(content);
});

it("indexes deep tracked names asynchronously beyond the old listing limit", async () => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  git("init", "--quiet");
  for (let i = 0; i < 505; i++) writeFileSync(join(root, "item" + i), "");
  mkdirSync(join(root, "src", "deep"), { recursive: true });
  writeFileSync(join(root, "src/deep/last.txt"), "");
  writeFileSync(join(root, ".gitignore"), "ignored.txt");
  writeFileSync(join(root, "ignored.txt"), "");
  git("add", ".");
  const listing = make().inventory(root, new AbortController().signal);
  expect(listing).toBeInstanceOf(Promise);
  const names = await listing;
  expect(names).toContain("src/deep/last.txt");
  expect(names).not.toContain("ignored.txt");
  expect(names.length).toBeGreaterThan(500);
  expect(names.length).toBeLessThanOrEqual(20000);
});
it("on retry expands only the originally typed mentions", async () => {
  writeFileSync(join(root, "a.txt"), "see @b.txt and @diff");
  writeFileSync(join(root, "b.txt"), "SECOND_CONTENT");
  const dispatch = vi.fn();
  const result = await expand(await expand("read @a.txt"), { dispatch });
  expect(dispatch).not.toHaveBeenCalled();
  expect(result).not.toContain("SECOND_CONTENT");
  expect(result).toContain("see @b.txt and @diff");
});
it("refuses a hard link to a file in a different root", async () => {
  writeFileSync(join(outside, "file"), "OUTSIDE_CONTENT");
  linkSync(join(outside, "file"), join(root, "link"));
  expect(await expand("@link")).not.toContain("OUTSIDE_CONTENT");
});

it("masks sensitive palette names in a single batch", async () => {
  writeFileSync(join(root, "OPAQUE_PRIVATE_SECRET.txt"), "");
  writeFileSync(join(root, "public.txt"), "");
  const mask = vi.fn((names: string) => names.replaceAll("OPAQUE_PRIVATE_SECRET", "masked"));
  const names = await make({ mask }).inventory(root, new AbortController().signal);
  expect(names).toContain("masked.txt");
  expect(names).toContain("public.txt");
  expect(mask).toHaveBeenCalledTimes(1);
});

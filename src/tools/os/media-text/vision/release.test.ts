import { expect, it, vi } from "vitest";
import { checkPermissions, checkDirectory, checkLibraries, checkParents, privateGroup, installedFiles, checkAlias, requireSetpriv, lockFiles } from "./host.js";

it("hashes every installed library and rejects changed bytes", async () => {
  const hash = vi.fn(async () => "bad");
  await expect(checkLibraries("/models", {"a.dll":"ok"}, hash)).rejects.toMatchObject({reason:"identity"});
  expect(hash).toHaveBeenCalledOnce();
});
it.each(["extra.so.2","foreign.DLL","other.exe","tool"])("rejects unlisted %s", name => {
  expect(() => checkDirectory([name],["server"])).toThrow();
  expect(() => checkDirectory(["server"],["server"])).not.toThrow();
});
const user = {uid: 42n, gid: 17n, mode: 0o755n};
const root = {...user, uid: 0n};
const writable = "cartella non protetta: scrivibile da altri utenti (chmod go-w)";
const foreign = "cartella di proprietà di un altro utente";
const extra = "file estranei nella cartella del binario";
const mismatch = "libreria diversa dall’elenco ammesso";

it.each(["/home/u/llm", "/opt/vision with spaces"])("stops at the trusted ancestor of %s", async dir => {
  const inspect = vi.fn(async (p: string) => p === "/home" || p === "/opt" ? root : user);
  await checkParents(dir, 42, inspect, async () => false);
  expect(inspect.mock.calls.at(-1)?.[0]).toBe(dir.split("/").slice(0, 2).join("/"));
  expect(inspect).not.toHaveBeenCalledWith("/");
});
it.each([
  ["/tmp/x", {...root, mode: 0o1777n}, writable],
  ["/home/u/llm", {...root, mode: 0o775n}, writable],
  ["/home/u/llm", {...user, uid: 13n}, foreign],
  ["/mnt/c", {...user, mode: 0o777n}, writable],
] as const)("rejects an unsafe ancestor of %s without disclosing paths", async (dir, ancestor, detail) => {
  await expect(checkParents(dir, 42, async p => p === dir ? user : ancestor, async () => true, () => true))
    .rejects.toMatchObject({reason:"identity", detail});
});
it.each([
  ["u:x:17:", true], ["u:x:17:u", true], ["u:x:18:", false], ["users:x:17:", false],
  ["u:x:17:u,other", false], ["u:x:17:\nalias:x:17:", false], ["", false],
])("verifies private membership in %s", async (groups, ok) => {
  const verify = async () => privateGroup(17n, 17, "u", String(groups), "u:x:42:17::/home/u:/bin/sh");
  expect(await verify()).toBe(ok);
  const check = checkParents("/home/u", 42, async p => p === "/home" ? root : {...user, mode: 0o775n}, verify, () => true);
  if (ok) await expect(check).resolves.toBeUndefined();
  else await expect(check).rejects.toMatchObject({reason:"identity", detail:writable});
});
it("denies a different process gid and another primary member", () => {
  expect(privateGroup(17n, 15, "u", "u:x:17:", "u:x:42:17:::")).toBe(false);
  expect(privateGroup(17n, 17, "u", "u:x:17:", "u:x:42:17:::\nv:x:43:17:::")).toBe(false);
});
it("checks optional archive bytes and exact link targets", async () => {
  const files = installedFiles(["server","LICENSE"], "server", {}, {LICENSE:"known"});
  await expect(checkLibraries("/private", files, async () => "changed")).rejects.toMatchObject({detail:extra});
  await expect(checkLibraries("/private", files, async () => "known")).resolves.toBeUndefined();
  expect(() => installedFiles(["server","constructor"], "server", {}, {})).toThrow(expect.objectContaining({detail:extra}));
  expect(() => checkAlias("libggml.so.1","libggml.so.1.3.0")).not.toThrow();
  expect(() => checkAlias("libggml.so.1","../secret")).toThrow(expect.objectContaining({detail:mismatch}));
  await expect(checkLibraries("/private", {"a.dll":"ok"}, async () => "bad")).rejects.toMatchObject({detail:mismatch});
});
it("explains missing setpriv", async () => {
  await expect(requireSetpriv(async () => { throw Error(); })).rejects.toMatchObject({reason:"unavailable",detail:expect.stringContaining("setpriv")});
});
it("holds weights and projector through ready or stop", async () => {
  const release = vi.fn();
  const lock = vi.fn(() => release);
  const unlock = lockFiles(["binary","weights","projector"],lock);
  expect(lock.mock.calls).toEqual([["binary"],["weights"],["projector"]]);
  expect(release).not.toHaveBeenCalled();
  unlock();
  expect(release).toHaveBeenCalledTimes(3);
});

it("rejects ACLs even on a private directory", async () => {
  const inspect = async (path: string) => path === "/home" ? root : {...user, mode:0o775n};
  await expect(checkParents("/home/u", 42, inspect, async () => true, () => false))
    .rejects.toMatchObject({detail:"cartella non protetta"});
});
it("explains unverifiable group membership", async () => {
  await expect(checkParents("/home/u", 42, async () => ({...user, mode:0o775n}), async () => undefined, () => true))
    .rejects.toMatchObject({detail:"permessi di gruppo non verificabili: usa chmod g-w sulle cartelle del modello"});
});
it("checks file ownership, group membership and ACLs", async () => {
  const file = (mode: bigint, uid = user.uid, group = true, clear = true) =>
    checkPermissions("/home/u/my model", {...user, uid, mode}, 42, async () => group, () => clear);
  await expect(file(0o666n)).rejects.toMatchObject({detail:writable});
  await expect(file(0o664n)).resolves.toBeUndefined();
  await expect(file(0o644n, 0n)).resolves.toBeUndefined();
  await expect(file(0o644n, 13n)).rejects.toMatchObject({detail:foreign});
  await expect(file(0o664n, 42n, false)).rejects.toMatchObject({detail:writable});
  await expect(file(0o664n, 42n, true, false)).rejects.toMatchObject({detail:"cartella non protetta"});
});

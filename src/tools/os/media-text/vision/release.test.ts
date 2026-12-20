import { expect, it, vi } from "vitest";
import { checkDirectory, checkLibraries, checkParents, requireSetpriv, lockFiles } from "./host.js";

it("hashes every installed library and rejects changed bytes", async () => {
  const hash = vi.fn(async () => "bad");
  await expect(checkLibraries("/models", {"a.dll":"ok"}, hash)).rejects.toMatchObject({reason:"identity"});
  expect(hash).toHaveBeenCalledOnce();
});
it.each(["extra.so.2","foreign.DLL","other.exe","tool"])("rejects unlisted %s", name => {
  expect(() => checkDirectory([name],["server"])).toThrow();
  expect(() => checkDirectory(["server"],["server"])).not.toThrow();
});
it.each([{uid:1n,mode:0o755n},{uid:2n,mode:0o775n}])("checks parents %o", async unsafe => {
  const safe = {uid:2n,mode:0o755n};
  await expect(checkParents("/models/vision/release","/models",2,async () => safe)).resolves.toBeUndefined();
  await expect(checkParents("/models/vision/release","/models",2,async path => path.endsWith("vision") ? unsafe : safe)).rejects.toMatchObject({reason:"identity"});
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

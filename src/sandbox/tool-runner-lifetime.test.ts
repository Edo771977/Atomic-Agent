import { expect, it } from "vitest";
import { linuxRunnerHasChildren } from "./tool-runner-lifetime.js";

function stat(pid: number, state = "S", start = "10") {
  const fields = [state, String(process.pid), "50", "50", ...Array<string>(15).fill("0"), start];
  return `${pid} (fixture) ${fields.join(" ")}`;
}
function fixture() {
  const files = new Map<string, string>([["/proc/sys/kernel/random/boot_id", "boot"], [`/proc/${process.pid}/task/${process.pid}/children`, ""]]);
  const tasks = [String(process.pid)];
  const io = { readText: (path: string) => { if (!files.has(path)) throw new Error("unavailable"); return files.get(path)!; }, list: (path: string) => path === `/proc/${process.pid}/task` ? tasks : [path.split("/")[2]!] };
  const setChildren = (text: string) => files.set(`/proc/${process.pid}/task/${process.pid}/children`, text);
  return { files, tasks, io, setChildren };
}
it("keeps a newly adopted live child even when absent from the whole-process snapshot", () => {
  const f = fixture(); f.setChildren("42"); f.files.set("/proc/42/stat", stat(42));
  expect(linuxRunnerHasChildren(new Set(), f.io)).toBe(true);
});
it("retains lifetime when a parent becomes zombie and a new child appears during the read", () => {
  const f = fixture(); f.setChildren("42");
  const read = f.io.readText;
  f.io.readText = path => { if (path === "/proc/42/stat") { f.setChildren("42 43"); return stat(42, "Z"); } return read(path); };
  expect(linuxRunnerHasChildren(new Set(), f.io)).toBe(true);
});
it("allows cleanup after a stable empty child list", () => {
  expect(linuxRunnerHasChildren(new Set(), fixture().io)).toBe(false);
});
it("allows cleanup after stable zombies without waiting for Node to reap adoptees", () => {
  const f = fixture(); f.setChildren("42"); f.files.set("/proc/42/stat", stat(42, "Z"));
  expect(linuxRunnerHasChildren(new Set(), f.io)).toBe(false);
});
it("keeps a zombie leader whose thread group has not finished", () => {
  const f = fixture(); f.setChildren("42"); f.files.set("/proc/42/stat", stat(42, "Z"));
  const list = f.io.list;
  f.io.list = path => path === "/proc/42/task" ? ["42", "43"] : list(path);
  expect(linuxRunnerHasChildren(new Set(), f.io)).toBe(true);
});
it("excludes only the exact trusted initial child start identity", () => {
  const f = fixture(); f.setChildren("42"); f.files.set("/proc/42/stat", stat(42));
  expect(linuxRunnerHasChildren(new Set(["42:boot:10"]), f.io)).toBe(false);
  f.files.set("/proc/42/stat", stat(42, "S", "11"));
  expect(linuxRunnerHasChildren(new Set(["42:boot:10"]), f.io)).toBe(true);
});
it("includes children owned by another runner thread", () => {
  const f = fixture(); f.tasks.push("77"); f.files.set(`/proc/${process.pid}/task/77/children`, "42"); f.files.set("/proc/42/stat", stat(42));
  expect(linuxRunnerHasChildren(new Set(), f.io)).toBe(true);
});
it.each(["unreadable", "short", "invalid-list"])("does not convert %s evidence into permission to clean up", kind => {
  const f = fixture(); f.setChildren(kind === "invalid-list" ? "not-a-pid" : "42");
  if (kind === "short") f.files.set("/proc/42/stat", "42 (fixture) S");
  expect(linuxRunnerHasChildren(new Set(), f.io)).toBe(true);
});

import { emptyHeadlessArgs, readHeadlessFlag } from "./run-headless-args.js";
import { describe, expect, it } from "vitest";
import { buildRunToolFilter, unmatchedToolPatterns } from "./run-tool-filter.js";
import { workerToolFilterFor } from "../tools/fusion/worker-tool-policy.js";

describe("#2001 selection only narrows authority", () => {
  it("keeps terminals and intersects exact/prefix allow and deny lists", () => {
    const result = buildRunToolFilter(["os.fs.*"], ["os.fs.write", "reply", "finish"]);
    expect(result).not.toHaveProperty("error");
    if ("error" in result) throw Error(result.error);
    for (const [name, allowed] of [["os.fs.read", true], ["os.fs.write", false], ["os.shell.run", false], ["tool.view", true], ["reply", true], ["finish", true]] as const) {
      expect(result.filter?.(name), name).toBe(allowed);
    }
  });
  it("rejects malformed entries rather than silently dropping a deny", () => {
    expect(buildRunToolFilter([], ["Bash(*)"])).toHaveProperty("error");
    expect(unmatchedToolPatterns(["os.fs.wirte", "mcp.absent.*"], ["os.fs.write"])).toEqual(["os.fs.wirte", "mcp.absent.*"]);
  });
  it("preserves no-selection behavior and translates supported aliases", () => {
    expect(buildRunToolFilter([], [])).toEqual({ patterns: [] });
    const result = buildRunToolFilter(["Read"], []);
    if ("error" in result) throw Error(result.error);
    expect(result.filter?.("os.fs.read")).toBe(true);
    expect(result.filter?.("tool.view")).toBe(true);
    expect(result.filter?.("os.shell.run")).toBe(false);
  });
  it("intersects parent, profile and worker ceilings without restoring excluded tools", () => {
    const filter = workerToolFilterFor(["os.fs.*", "memory.*", "fusion.*"], name => name !== "os.fs.write");
    expect(filter("os.fs.read")).toBe(true);
    for (const name of ["os.fs.write", "os.shell.run", "memory.profile.set", "fusion.delegate"]) expect(filter(name), name).toBe(false);
  });
});


it.each(["--allowed-tools", "--disallowed-tools"])("bounds each entry and the combined repeated list for %s", flag => {
  expect(readHeadlessFlag([flag, "x".repeat(129)], 0, emptyHeadlessArgs())).toHaveProperty("error");
  expect(readHeadlessFlag([flag, Array.from({ length: 129 }, (_, i) => `tool${i}`).join(",")], 0, emptyHeadlessArgs())).toHaveProperty("error");
  const acc = emptyHeadlessArgs();
  expect(readHeadlessFlag([flag, Array.from({ length: 128 }, (_, i) => `tool${i}`).join(",")], 0, acc)).toBe(1);
  expect(readHeadlessFlag([flag, "another"], 0, acc)).toHaveProperty("error");
});

it("keeps profile discovery tools visible even when explicitly denied", () => {
  const result = buildRunToolFilter(["Read"], ["tool.*"]);
  if ("error" in result) throw Error(result.error);
  for (const name of ["tool.view", "tool.search", "reply", "finish"]) expect(result.filter?.(name), name).toBe(true);
  expect(result.filter?.("os.fs.write")).toBe(false);
});


it.each(["os.*", "os.code.*"])("requires exact LSP opt-in even under %s", wildcard => {
  const broad = buildRunToolFilter([wildcard], []); if ("error" in broad) throw Error(broad.error);
  expect(broad.filter?.("os.code.lsp")).toBe(false);
  expect(broad.filter?.("os.code.search" )).toBe(true);
  const explicit = buildRunToolFilter([wildcard, "os.code.lsp"], []); if ("error" in explicit) throw Error(explicit.error);
  expect(explicit.filter?.("os.code.lsp")).toBe(true);
});

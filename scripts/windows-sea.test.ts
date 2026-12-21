import { expect, it, vi } from "vitest";
import { BUNDLE_TARGETS, SEA_TARGETS, betterSqlite3BindingPath } from "./bundle-targets.js";
import { consumeMediaText } from "../src/tools/os/media-text/media-text-consumer.js";

it.each(["arm64", "x64"])("packages Windows %s with its matching SQLite binding", arch => {
  const target = SEA_TARGETS.find(t => t.slug === "win32-" + arch);
  expect(target).toMatchObject({ platform: "win32", arch, executableName: "atomic-agent.exe", archiveExt: "zip" });
  expect(betterSqlite3BindingPath(target!)).toBe("prebuilds/win32-" + arch + ".node");
});

it("offers OCR on Windows ARM64 before opening the image or loading the x64 decoder", async () => {
  if (process.platform !== "win32" || process.arch !== "arm64") vi.stubGlobal("process", Object.create(process, {
    platform: { value: "win32" }, arch: { value: "arm64" },
  }));
  try {
    expect(await consumeMediaText("sub dir/photo.png", {} as never, {} as never, undefined, "vision"))
      .toMatchObject({ status: "ask-human", reason: expect.stringMatching(/Windows x64.*--engine ocr/) });
  } finally { vi.unstubAllGlobals(); }
});

it("keeps the ARM64 desktop build out of the public CLI distribution matrix", () => {
  expect(BUNDLE_TARGETS.filter(t => t.platform === "win32").map(t => t.slug)).toEqual(["win32-x64"]);
});

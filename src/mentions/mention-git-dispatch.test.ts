import { expect, it, vi } from "vitest";
import { createScopedMentions } from "./scoped-mentions.js";

it("routes diff and bounded history through the host's guarded tool dispatch with local path filters", async () => {
  const dispatch = vi.fn(async () => ({ tool: "fixture", status: "ok" as const, summary: "inert git data", details: {}, truncated: false }));
  const service = createScopedMentions({ roots: () => [process.cwd()], protectedFiles: () => [], protectedFolders: () => [],
    mask: text => text, onRead() {}, onUntrusted() {}, offline: () => false, dispatch });
  const signal = new AbortController().signal;
  await service.expand("@diff @git:999", process.cwd(), signal);
  expect(dispatch).toHaveBeenNthCalledWith(1, "os.git.diff", { revisionRange: "HEAD", paths: ["."] }, signal);
  expect(dispatch).toHaveBeenNthCalledWith(2, "os.git.log", { limit: 20, path: "." }, signal);
});
it("rejects source capture truncation even if the projected summary fits", async () => {
  const service = createScopedMentions({ roots: () => [process.cwd()], protectedFiles: () => [], protectedFolders: () => [],
    mask: text => text, onRead() {}, onUntrusted() {}, offline: () => false,
    dispatch: async () => ({ tool: "fixture", status: "ok", summary: "PARTIAL_CAPTURE_SECRET", details: { truncated: true }, truncated: false }) });
  expect(await service.expand("@diff", process.cwd(), new AbortController().signal)).not.toContain("PARTIAL_CAPTURE_SECRET");
});

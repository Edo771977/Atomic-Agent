import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLspReadDispatch } from "./lsp-read-dispatch.js";
let root: string, source: string, outside: string;
const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "diagnostic fixture ")));
  source = join(root, "source.ts"); outside = join(root, "outside file.ts");
  writeFileSync(source, "inert source"); writeFileSync(outside, "inert outside");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
async function diagnostic(message: string) {
  const uri = pathToFileURL(source).href, sync = vi.fn(), request = vi.fn(async () => ({ items: [{ range, message }] }));
  const dispatch = createLspReadDispatch({ transport: { sync, request }, checkRead: async (_tool, args) => args.path === outside ? { status: "error" } as never : null,
    protectedInputs: () => [], readRoots: () => [root], maskOutput: value => value.replaceAll("FIXTURE_SECRET", "[secret]") });
  return dispatch({ action: "diagnostics", uri, line: 0, character: 0, languageId: "typescript" }, { workingDir: root, sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal });
}
it.each(["Cannot find module 'react/jsx-runtime'", "Cannot find module '@/components/Button'.", "Cannot find module './missing'.", "Expected 1/2 arguments"])("keeps ordinary diagnostic text: %s", async message => {
  expect(await diagnostic(message)).toEqual({ kind: "diagnostics", diagnostics: [{ range, message }] });
});
it("masks only the existing refused diagnostic token and applies host secret masking to the complete message", async () => {
  expect(await diagnostic(`FIXTURE_SECRET before '${outside}' after`)).toEqual({ kind: "diagnostics", diagnostics: [{ range, message: "[secret] before '[path]' after" }] });
});

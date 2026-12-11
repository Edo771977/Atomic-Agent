import { expect, it } from "vitest";
import { resolve } from "node:path";
import { buildOsSandboxPolicy } from "../../../../sandbox/os-sandbox.js";
import { explainLspReadDiagnostic, lspReadPolicy, sharedLibraryPaths } from "./lsp-read-isolation.js";

it("parses exact shared libraries including spaces and refuses missing libraries", () => {
  expect(sharedLibraryPaths("linux-vdso.so.1 (0x123)\n libx.so => /usr/lib/a space/libx.so (0xabcd)\n /lib/ld-linux.so (0x1234)")).toEqual(["/usr/lib/a space/libx.so", "/lib/ld-linux.so"]);
  expect(() => sharedLibraryPaths("libx.so => not found")).toThrow("LSP read isolation");
});
it("uses explicit runtime reads and a read-only project without altering the default policy", () => {
  const root = resolve("nested project"), binary = resolve("runtime", "node");
  const strict = lspReadPolicy(root, [binary]);
  expect(strict.strictReadIsolation).toBe(true);
  expect(strict.writableRoots).toEqual([]);
  expect(strict.toolchainRoots).toContain(binary);
  expect(strict.toolchainRoots).toContain(root);
  const ordinary = buildOsSandboxPolicy({ workspaceRoots: [root], network: false });
  expect(ordinary.strictReadIsolation).toBeUndefined();
  expect(ordinary.writableRoots).toContain(root);
});
it("explains missing hoisted dependencies and preserves an ordinary type diagnostic", () => {
  for (const code of [2307, 6053, 5083]) expect(explainLspReadDiagnostic({ code, message: "missing dependency" }).message).toContain("No open-read fallback");
  const ordinary = { code: 2322, message: "Type mismatch" };
  expect(explainLspReadDiagnostic(ordinary)).toBe(ordinary);
});

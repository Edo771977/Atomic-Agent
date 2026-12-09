import { expect, it } from "vitest";
import { parseAppManifest } from "./app-format.js";
const manifest = { version: 1, id: "normal-app", name: "ordinary", entry: "index.html", bytes: 0,
  createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z" };
const controls = [...Array.from({ length: 5 }, (_, i) => 0x202a + i), ...Array.from({ length: 4 }, (_, i) => 0x2066 + i)].map(n => n.toString(16));
it.each(controls)("refuses bidirectional display control U+%s in app names", code => {
  expect(parseAppManifest(JSON.stringify({ ...manifest, name: "safe" + String.fromCharCode(parseInt(code, 16)) + "hidden" }))).toBeNull();
});
it.each(["App di città", "تطبيق عادي", "正常名字", "normal a/b"])("accepts an ordinary international display name: %s", name => {
  expect(parseAppManifest(JSON.stringify({ ...manifest, name }))?.name).toBe(name);
});

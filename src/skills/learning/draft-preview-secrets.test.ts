import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { KnownSecret } from "../../error-reporting/secret-detector.js";
import { runLearnCommand } from "./learn-command.js";
import { savePendingDraft } from "./pending-drafts.js";

it.each(["content", "reason", "name", "current", "sources", "origin"])("withholds JSON preview when %s becomes a known secret after saving", async field => {
  // realpath: on Windows tmpdir() can be an 8.3 short path, which savePendingDraft rejects as non-canonical.
  const root = await realpath(await mkdtemp(join(tmpdir(), "draft-secrets-")));
  try {
    const secret = "opaque-preview-credential";
    const known: KnownSecret[] = [];
    const skillsDir = join(root, "skills");
    const content = "---\nname: review-report\ndescription: Review report headings.\n---\nCompare report headings with the checklist.\n" + (field === "content" ? secret : "");
    const name = field === "name" ? secret : "review-report";
    const draft = await savePendingDraft(root, { kind: field === "current" ? "patch" : "create", name, reason: field === "reason" ? secret : "a useful review", sources: [field === "sources" ? secret : "a local file"], origin: field === "origin" ? secret : "tui", content, ...(field === "current" ? { targetHash: "fixture" } : {}) });
    if (field === "current") {
      await mkdir(join(skillsDir, name), { recursive: true });
      await writeFile(join(skillsDir, name, "SKILL.md"), content + secret);
    }
    known.push({ label: "fixture", value: secret, exact: true });
    const result = await runLearnCommand({ kind: "show", id: draft.id, json: true }, { stateDir: root, skillsDir, knownSecrets: () => known });
    expect(result).toMatchObject({ ok: false, skillsChanged: false });
    expect(result.text).toMatch(/credential/i);
    expect(result.text).not.toContain(secret);
    expect(result.text).not.toContain(content.trim());
  } finally { await rm(root, { recursive: true, force: true }); }
});

import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AgentRuntime } from "../../runtime/bootstrap.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { learnedSkillScope } from "../../skills/learning/learn-scope.js";
import { draftFingerprint, hashSkillText, listPendingDrafts, pendingDraftSkillFile, savePendingDraft } from "../../skills/learning/pending-drafts.js";
import { SkillsOrchestrator } from "./skills-orchestrator.js";
import { makeTuiEventBus } from "../tui-app.js";

describe("W8.1 preserves the #201 TUI decision", () => {
  it.each(["approve", "changed bytes", "tool child", "new secret", "another chat", "secret before preview"])("%s after preview", async scenario => {
    const root = await mkdtemp(join(tmpdir(), "w81-confirm-"));
    const savedMarker = process.env.ATOMIC_AGENT_TOOL_CHILD;
    try {
      let session = createEmptySessionState({ id: "w81", workingDir: root });
      const scope = learnedSkillScope(root, root);
      const content = "---\nname: review-report\ndescription: Review a report using the release checklist.\n---\nCompare the report headings with the release checklist and record each missing heading.\n";
      const draft = await savePendingDraft(scope.stateDir, { kind: "create", name: "review-report", reason: "release checklist", sources: ["a local file"], content });
      const config = { paths: { stateDir: root, globalSkillsDir: join(root, "global"), projectSkillsDirName: ".atomic-agent/skills" }, llm: { providers: [] as Array<{ id: string; apiKey: string }> } };
      const runtime = { config, capabilities: { workingDir: root }, getSessionWorkspace: () => null,
        skillCatalog: [], skillCatalogDropped: 0, turnController: { isBusy: () => false }, sessionStore: { liveFolderTurn: () => false }, skillRegistry: { listAll: () => [] }, refreshSkills: vi.fn(async () => {}) } as unknown as AgentRuntime;
      const emit = vi.fn();
      const bus = makeTuiEventBus();
      bus.subscribe(emit);
      const orchestrator = new SkillsOrchestrator(runtime, bus, { currentSession: () => session });
      if (scenario === "secret before preview") config.llm.providers.push({ id: "fixture", apiKey: "release checklist" });
      await orchestrator.runLearnCommand({ kind: "approve", id: draft.id, fingerprint: draftFingerprint(draft, content) });
      const preview = String(emit.mock.lastCall?.[0]?.text);
      if (scenario === "secret before preview") {
        expect(preview).toMatch(/credential/i);
        expect(preview).not.toContain("release checklist");
        expect(preview).not.toContain("/learn confirm");
        expect(existsSync(join(scope.skillsDir, "review-report", "SKILL.md"))).toBe(false);
        orchestrator.shutdown();
        return;
      }
      expect(preview).toContain(content.trimEnd());
      expect(existsSync(join(scope.skillsDir, "review-report", "SKILL.md"))).toBe(false);
      const confirmation = preview.match(/\/learn confirm ([a-f0-9]{16})/)?.[1];
      expect(confirmation).toBeTruthy();
      if (!confirmation) throw new Error("Missing preview confirmation");
      if (scenario === "changed bytes") await writeFile(pendingDraftSkillFile(scope.stateDir, draft.id), content + "Changed after review.\n");
      if (scenario === "tool child") process.env.ATOMIC_AGENT_TOOL_CHILD = "1";
      if (scenario === "new secret") config.llm.providers.push({ id: "fixture", apiKey: "release checklist" });
      if (scenario === "another chat") session = { ...session, id: "different" };
      await orchestrator.runLearnCommand({ kind: "confirm", confirmation });
      const file = join(scope.skillsDir, "review-report", "SKILL.md");
      if (scenario === "approve") {
        expect(await readFile(file, "utf8")).toBe(content);
        expect(await readFile(join(scope.skillsDir, "review-report", ".approved-sha256"), "utf8")).toBe(hashSkillText(content));
        expect(await listPendingDrafts(scope.stateDir)).toEqual([]);
      } else {
        expect(existsSync(file)).toBe(false);
        expect(await listPendingDrafts(scope.stateDir)).toHaveLength(1);
      }
      orchestrator.shutdown();
    } finally {
      if (savedMarker === undefined) delete process.env.ATOMIC_AGENT_TOOL_CHILD;
      else process.env.ATOMIC_AGENT_TOOL_CHILD = savedMarker;
      await rm(root, { recursive: true, force: true });
    }
  });
});

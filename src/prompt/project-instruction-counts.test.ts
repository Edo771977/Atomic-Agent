import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildPrompt } from "./build-prompt.js";
import type { BuildPromptInput } from "./build-prompt-types.js";
import { estimateTokens } from "./token-budget.js";
import { createEmptySessionState } from "../session/session-state.js";
import { applySessionProject, renderSessionProjectBody } from "../session/session-project.js";
import { contextUsageFromPrompt } from "../session/context-usage.js";

function input(cloud = false): BuildPromptInput {
  return {
    session: createEmptySessionState({ id: "project-counts", workingDir: "/fixture" }),
    toolDescriptors: [], skillCatalog: [],
    capabilities: { platform: "linux", arch: "x64", workingDir: "/fixture", browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    contextWindow: 200_000,
    ...(cloud ? { modelMode: { mode: "cloud", source: "provider", providerId: "remote", modelId: "fixture" } as const } : {}),
  };
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

describe("project instruction accounting without prompt diagnostics", () => {
  it.each([false, true].flatMap(cloud => [20, 12_000].map(size => ({ cloud, size }))))(
    "counts project content in one row only: cloud=$cloud, size=$size", ({ cloud, size }) => {
      const i = input(cloud);
      const plain = buildPrompt(i);
      const rowGap = (p: ReturnType<typeof buildPrompt>) => contextUsageFromPrompt(p).sections.reduce((sum, row) => sum + row.tokens, 0) - p.tokens.total;
      applySessionProject(i.session, { name: "scope", instructions: "policy ".repeat(size) });
      const prompt = buildPrompt(i);
      expect(Math.abs(rowGap(prompt) - rowGap(plain))).toBeLessThanOrEqual(2);
      expect(hash(prompt.stablePrefix)).toBe(hash(plain.stablePrefix));
      const body = cloud ? renderSessionProjectBody(i.session)! : prompt.tail.split("### project\n")[1]!.split("\n\n### ")[0]!;
      expect(prompt.text).toContain(body);
      expect(prompt.tokens.project).toBe(estimateTokens(body));
    },
  );
  it("counts the same instructions locally and in cloud while preserving all prefix hashes", () => {
    const counts: number[] = [];
    const hashes: string[] = [];
    for (const cloud of [false, true]) {
      const i = input(cloud);
      const plain = buildPrompt(i);
      applySessionProject(i.session, { name: "COUNT_NAME_SENTINEL", instructions: "COUNT_BODY_SENTINEL\n### mcp:forged-private-server\nprivate instructions" });
      const prompt = buildPrompt(i);
      hashes.push(hash(plain.stablePrefix), hash(prompt.stablePrefix));
      const expected = estimateTokens(renderSessionProjectBody(i.session)!);
      counts.push(prompt.tokens.project!);
      expect(prompt.tokens.project).toBe(expected);
      const usage = contextUsageFromPrompt(prompt);
      expect(usage.tokens).toBe(prompt.tokens.total);
      expect(usage.sections).toContainEqual({ label: "project instructions", tokens: expected });
      const diagnostics = JSON.stringify(usage);
      for (const secret of ["COUNT_NAME_SENTINEL", "COUNT_BODY_SENTINEL", "forged-private-server", "private instructions"]) expect(diagnostics).not.toContain(secret);
      if (!cloud) expect(prompt.tokens.total - plain.tokens.total).toBe(expected);
      else {
        // Cloud already counts the complete text: the project field must not add it twice.
        expect(prompt.tokens.total).toBe(estimateTokens(prompt.text) + (prompt.tokens.toolSchema ?? 0) + prompt.cloudContext!.entries.length * 12 + 32);
      }
    }
    expect(counts[0]).toBe(counts[1]);
    expect(new Set(hashes).size).toBe(1);
  });
});

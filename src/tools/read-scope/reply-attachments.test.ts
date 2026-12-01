import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { compressToolResult } from "../../compressor/result-compressor.js";
import { ToolRegistry, type ToolContext } from "../tool-registry.js";
import { readReplyAttachment } from "../../channels/reply-attachment-bytes.js";
import { policyCallRefusal } from "../../policy/policy-enforce.js";
import { replyTool } from "../conversation/reply.js";
import { readTaintTargets } from "./read-taint-targets.js";
import { confineReads } from "./confine-reads.js";
import { findStateSecretReads, type StateSecrets } from "./state-secrets.js";

// ATO-2807: `reply.attachments` uploads each file to the Telegram or
// Discord chat. It only checked that the file exists, so a guest or an
// injected instruction could have the agent's `.env` sent as a file.
// The attachments are now checked like reads.
describe("reply attachments are checked like reads (ATO-2807)", () => {
  let home: string;
  let stateDir: string;
  let work: string;
  let dotenv: string;
  let secrets: StateSecrets;

  beforeEach(() => {
    home = realpathSync.native(mkdtempSync(join(tmpdir(), "reply-attachments-")));
    stateDir = join(home, ".atomic-agent");
    work = join(home, "project");
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(work, { recursive: true });
    dotenv = join(stateDir, ".env");
    writeFileSync(dotenv, "OPENAI_API_KEY=sk-secret\n");
    writeFileSync(join(work, "report.md"), "# report\n");
    secrets = { stateDir, files: [dotenv] };
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  const ctx = (guest = false): ToolContext => ({
    workingDir: work,
    sessionId: "s-reply",
    stepIndex: 0,
    signal: new AbortController().signal,
    ...(guest ? { guest: true } : {}),
  });

  it("asks state_secret for the agent's .env, as an array, a string or with spaces", () => {
    for (const attachments of [[dotenv], dotenv, [`  ${dotenv} `]]) {
      expect(findStateSecretReads("reply", { text: "ok", attachments }, ctx(), secrets)).toEqual([dotenv]);
    }
    expect(findStateSecretReads("reply", { text: "ok", attachments: ["report.md"] }, ctx(), secrets)).toEqual([]);
    expect(findStateSecretReads("reply", { text: "ok" }, ctx(), secrets)).toEqual([]);
  });

  it("exposes each trimmed input to read taint and organization policy", () => {
    const args = { attachments: [" report.md ", dotenv] };
    expect(readTaintTargets("reply", args, work)).toEqual([join(work, "report.md"), dotenv]);
    expect(policyCallRefusal({ rules: [], mcpAllowlists: [], sources: [
      { kind: "user", location: dotenv, state: "missing" },
    ] }, "reply", args, work)).toMatch(/protected/i);
  });

  it("confines worker attachments to the real folder, including an alias into a sibling", async () => {
    const link = join(work, "sibling");
    symlinkSync(stateDir, link, "junction");
    const registry = new ToolRegistry();
    registry.register(replyTool);
    confineReads(registry, { grantedDirs: () => [] });
    const worker = { ...ctx(), sessionId: "s-w-attachment" };
    const refusal = await registry.invoke("reply", { text: "ok", attachments: " sibling/.env " }, worker);
    expect(refusal.status).toBe("error");
    expect(refusal.details?.attachments).toBeUndefined();
    expect((await registry.invoke("reply", { text: "ok", attachments: "report.md" }, worker)).status).toBe("ok");
  });

  it("pins the accepted destination before a link is redirected and checks it at delivery", async () => {
    const folder = join(work, "docs");
    const link = join(work, "current");
    mkdirSync(folder);
    writeFileSync(join(folder, "file.txt"), "allowed");
    writeFileSync(join(stateDir, "file.txt"), "other fixture");
    symlinkSync(folder, link, "junction");
    const registry = new ToolRegistry({ beforeInvoke: async () => {
      rmSync(link);
      symlinkSync(stateDir, link, "junction");
    } });
    registry.register(replyTool);
    confineReads(registry, { grantedDirs: () => [] });
    const result = await registry.invoke("reply", { text: "ok", attachments: " current/file.txt " }, ctx());
    const path = join(folder, "file.txt");
    expect(result.details?.attachments).toEqual([path]);
    expect((await readReplyAttachment(path, 7)).toString()).toBe("allowed");
    await expect(readReplyAttachment(path, 6)).rejects.toThrow(/limit/);
    renameSync(folder, join(work, "original"));
    symlinkSync(stateDir, folder, "junction");
    await expect(readReplyAttachment(path, 100)).rejects.toThrow(/changed/);
  });

  it("is enforced at dispatch: a guest's reply with the .env never runs", async () => {
    const registry = new ToolRegistry();
    let runs = 0;
    registry.register({
      name: "reply",
      description: "reply",
      readonly: true,
      argsJsonSchema: { type: "object" },
      run: async (args: unknown) => {
        runs += 1;
        return compressToolResult({ tool: "reply", status: "ok", output: JSON.stringify(args) });
      },
    } as unknown as Parameters<ToolRegistry["register"]>[0]);
    confineReads(registry, { grantedDirs: () => [] });
    writeFileSync(join(work, ".env"), "fixture");
    for (const path of [dotenv, join(home, "notes.txt"), ".env"]) {
      const sent = await registry.invoke("reply", { text: "ok", attachments: [path] }, ctx(true));
      expect(sent.status).toBe("error");
      expect(runs).toBe(0);
    }
    expect((await registry.invoke("reply", { text: "ok", attachments: ["report.md"] }, ctx(true))).status).toBe("ok");
    expect(runs).toBe(1);
  });
});

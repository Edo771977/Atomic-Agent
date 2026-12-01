import { describe, expect, it } from "vitest";
import { dispatchSlashCommand } from "./slash-command-handler.js";

describe("/sessions Trash routing", () => {
  it("keeps the session picker for bare /sessions", () => {
    const result = dispatchSlashCommand("/sessions");
    expect(result.triggerSessionPicker).toBe(true);
    expect(result.forwardAsMessage).toBe(false);
    expect(result.actions).toEqual([]);
    expect(result.systemMessage).toBeUndefined();
    expect(result).not.toHaveProperty("sessionsTrash");
  });

  it.each(["--deleted", "--trash"])("routes %s to the Trash list without a picker or prompt", flag => {
    const result = dispatchSlashCommand(`/sessions ${flag}`);
    expect(result).toMatchObject({ sessionsTrash: { verb: "list" } });
    expect(result.triggerSessionPicker).toBe(false);
    expect(result.forwardAsMessage).toBe(false);
    expect(result.clearBuffer).toBe(true);
    expect(result.actions).toEqual([]);
    expect(result.systemMessage).toBeUndefined();
  });

  it("routes --restore with the supplied session id without a picker or prompt", () => {
    const result = dispatchSlashCommand("/sessions --restore chat-restore-0123");
    expect(result).toMatchObject({ sessionsTrash: { verb: "restore", target: "chat-restore-0123" } });
    expect(result.triggerSessionPicker).toBe(false);
    expect(result.forwardAsMessage).toBe(false);
    expect(result.clearBuffer).toBe(true);
    expect(result.actions).toEqual([]);
    expect(result.systemMessage).toBeUndefined();
  });

  it.each([
    "--restore",
    "--restore chat-id extra",
    "--deleted extra",
    "--trash extra",
    "--deleted --restore chat-id",
    "--unknown",
  ])("rejects %s with usage and no picker, restore or prompt", args => {
    const result = dispatchSlashCommand(`/sessions ${args}`);
    expect(result.systemMessage).toContain("usage: /sessions");
    expect(result.triggerSessionPicker).toBe(false);
    expect(result.forwardAsMessage).toBe(false);
    expect(result.actions).toEqual([]);
    expect(result).not.toHaveProperty("sessionsTrash");
  });
});

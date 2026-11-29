import { afterEach, expect, it, vi } from "vitest";
import { createEmptySessionState } from "../session/session-state.js";
import { deriveChatSessionId } from "./openai-session-id.js";
import { resolveWebhookSessionId } from "./route-webhooks.js";
import { startTestHarness, type Harness } from "./test-harness.js";

let h: Harness | undefined;
afterEach(async () => { vi.restoreAllMocks(); await h?.cleanup(); h = undefined; });
const afterDeletion = async (id: string) => {
  h!.runtime.sessionStore.delete(id);

};
it("persists a new OpenAI chat with the same derived id after deletion", async () => {
  h = await startTestHarness();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const id = deriveChatSessionId(null, "hello");
  const send = () => fetch(`${h!.baseUrl}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "atomic-agent", messages: [{ role: "user", content: "hello" }] }) });
  expect((await send()).status).toBe(200);
  expect(h.runtime.sessionStore.load(id)).not.toBeNull();
  await afterDeletion(id);
  expect((await send()).status).toBe(200);
  expect(h.runtime.sessionStore.load(id)?.turns.some(t => t.kind === "user" && t.text === "hello")).toBe(true);
});
it("persists a new AG-UI thread after deletion of its client-chosen id", async () => {
  h = await startTestHarness();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const id = "client-thread";
  const send = async () => { const r = await fetch(`${h!.baseUrl}/api/ag-ui`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadId: id, runId: "run", messages: [{ id: "u", role: "user", content: "hello" }] }) });
    expect(r.status).toBe(200); await r.text(); };
  await send(); await afterDeletion(id); await send();
  expect(h.runtime.sessionStore.load(id)?.turns.some(t => t.kind === "user")).toBe(true);
});
it.each(["named", "persistent"] as const)("persists a new webhook %s session after deletion", async sessionMode => {
  h = await startTestHarness();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const config = { userMessageTemplate: "hello", sessionMode, sessionId: "named-hook" };
  const id = resolveWebhookSessionId(config, "daily", h.runtime)!;
  const run = async () => {
    const initial = h!.runtime.sessionStore.load(id) ?? createEmptySessionState({ id, workingDir: h!.workingDir });
    await h!.runtime.runTurn(initial, "webhook message", { origin: "http" });
  };
  await run(); await afterDeletion(id);
  expect(resolveWebhookSessionId(config, "daily", h.runtime)).toBe(id);
  await run();
  expect(h.runtime.sessionStore.load(id)?.turns.some(t => t.kind === "user")).toBe(true);
});

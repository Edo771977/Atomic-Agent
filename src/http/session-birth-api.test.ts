import { expect, it } from "vitest";
import { startTestHarness } from "./test-harness.js";

it("omits the internal birth identity from session detail without altering storage", async () => {
  const harness = await startTestHarness();
  try {
    const state = harness.runtime.createSession();
    expect(state.birthId).toBeTruthy();
    const response = await fetch(`${harness.baseUrl}/api/sessions/${state.id}`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).not.toHaveProperty("birthId");
    expect(body).toMatchObject({ id: state.id, workingDir: state.workingDir });
    expect(harness.runtime.sessionStore.load(state.id)?.birthId).toBe(state.birthId);
  } finally { await harness.cleanup(); }
});

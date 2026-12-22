import { createHash } from "node:crypto";
import { readdirSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../approval/approval-gate.js";
import { approvalRequestPayload } from "../sidecar/approval-payload.js";
import { resetConfigCache, USER_CONFIG_DEFAULTS } from "../config/index.js";
import { createAgentRuntime } from "./bootstrap.js";
import { createScenarioConsumer } from "./scenario-consumer.js";

const original = { version: 1, name: "form", createdAt: "2026-12-13T00:00:00.000Z",
  params: [{ name: "pin", type: "code", secret: true, charset: "digits", minLength: 4 }],
  steps: [{ kind: "type", param: "pin", target: { role: "textbox", name: "PIN" } }] };
const updated = { ...original, params: [{ ...original.params[0], minLength: 6 }],
  steps: [...original.steps, { kind: "check", state: "checked", timeoutMs: 1200, target: { role: "checkbox", name: "Ready" } }] };
const native = process.env.ATOMIC_AGENT_SCENARIO_REPLAY_FS === "1";
const rounds = Array.from({ length: 20 }, (_, i) => i + 1);
it.runIf(native).each(rounds)("replacement on disk, round %i", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario replacement città ")));
  const project = join(root, "Project with spaces"), dir = join(project, "data"), state = join(root, "state");
  const file = join(dir, "form.json"), archive = join(state, "scenarios", "store.json");
  const sentinel = "InertScenarioSentinel_92631", sinks: unknown[] = [];
  let action = "allow", controller = new AbortController();
  const requests: ApprovalRequest[] = [], previews: string[] = [];
  const gate = new ApprovalGate({ level: 4, emit: request => {
    requests.push(request);
    sinks.push(approvalRequestPayload(request, gate));
    if (action === "change") writeFileSync(file, JSON.stringify(original));
    if (action === "swap") {
      writeFileSync(file + ".new", JSON.stringify(updated));
      renameSync(file + ".new", file);
    }
    if (action === "archive") writeFileSync(archive, readFileSync(archive, "utf8") + " ");
    if (action === "cancel") controller.abort();
    gate.resolve({ approvalId: request.approvalId, approved: action !== "deny" && action !== "secret" });
  } });
  const consumer = createScenarioConsumer({
    enabled: () => true, browserEnabled: () => true, stateDir: () => state, readRoots: () => [root],
    protectedInputs: () => [], memoryEnabled: () => true, checkRead: async () => null,
    approval: { approvalRequired: true, approvals: gate }, backend: () => ({ scenarioReplayAllowed: () => true }) as never,
    policy: () => ({ allowedDomains: [], blockedDomains: [] }), dispatchGuard: () => null,
    onDispatch: () => {}, onUntrustedOutput: () => {}, maskOutput: value => value.replaceAll(sentinel, "[masked]"),
  });
  const command = (raw = 'save "internal link/form.json"') => consumer.execute(raw, {
    workingDir: project, sessionId: "test", stepIndex: 0, signal: controller.signal,
  }, { present: text => previews.push(text), requestParameter: async () => sentinel });
  try {
    mkdirSync(dir, { recursive: true }); mkdirSync(state);
    symlinkSync(dir, join(project, "internal link"), process.platform === "win32" ? "junction" : "dir");
    writeFileSync(file, JSON.stringify(original));
    const first = await command();
    expect(first.ok).toBe(true);
    expect((await command("trust form")).ok).toBe(true);
    const old = readFileSync(archive, "utf8");
    writeFileSync(file, JSON.stringify({ ...updated,
      steps: [...updated.steps, { kind: "type", target: { role: "textbox", name: "PIN" }, text: sentinel }] }));
    const refused = await command();
    expect(refused.ok).toBe(false);
    expect(JSON.stringify({ previews, requests, sinks, refused })).not.toContain(sentinel);
    expect(readFileSync(archive, "utf8")).toBe(old);
    for (action of ["change", "swap", "secret", "cancel", "archive"]) {
      controller = new AbortController();
      writeFileSync(file, JSON.stringify(action === "secret" ? { ...updated,
        params: [...updated.params, { name: "secret_sentinel", secret: true }] } : updated));
      requests.length = 0; gate.forgetDeclined("test");
      const result = await command();
      expect(result.ok, action).toBe(false);
      expect(requests, action).toHaveLength(1);
      expect(requests[0]).toMatchObject({ tool: "scenario.store", oneShot: true, askEveryLevel: true });
      expect(requests[0]!.preview).toBe(previews.at(-1));
      expect(JSON.stringify({ previews, requests, sinks, result })).not.toContain(sentinel);
      expect(JSON.stringify({ previews, requests, sinks, result })).not.toContain("secret_sentinel");
      expect(readFileSync(archive, "utf8")).toBe(old + (action === "archive" ? " " : ""));
    }
    action = "allow"; gate.forgetDeclined("test");
    const saved = await command();
    expect(saved.ok, saved.text).toBe(true);
    const entry = JSON.parse(readFileSync(archive, "utf8")).scenarios[0];
    expect(entry).toEqual(updated);
    const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
    expect(saved.text).toContain(hash);
    const preview = previews.at(-1)!;
    for (const text of [first.text.match(/[0-9a-f]{64}/)![0], hash, "Step 2", "checked", "timeoutMs=1200", "Parameter 1", "secret [masked]", "minLength=4", "minLength=6"])
      expect(preview).toContain(text);
    expect(preview).not.toContain("pin");
    expect((await command("list")).text).toContain("not trusted");
    action = "deny"; requests.length = 0;
    expect((await command("replay form")).ok).toBe(false);
    expect(requests.map(r => r.tool)).toEqual(["scenario.trust"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

it.runIf(native)("keeps a rejected replacement out of runtime logs, traces and saved history", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario preview ")));
  const state = join(root, "state"), file = join(root, "flow.json");
  const sentinel = "InertScenarioSentinel_92631", sinks: unknown[] = [];
  const config = structuredClone(USER_CONFIG_DEFAULTS);
  config.browser.scenarios.enabled = true; config.agent.nameSessions = false; config.tracing.trace.enabled = true;
  mkdirSync(state); writeFileSync(join(state, "config.json"), JSON.stringify(config));
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", state); vi.stubEnv("ATOMIC_AGENT_GRAMMARS_DIR", join(process.cwd(), "grammars")); resetConfigCache();
  let runtime: Awaited<ReturnType<typeof createAgentRuntime>> | undefined;
  try {
    runtime = await createAgentRuntime({ workingDir: root, approvalLevel: 1,
      overrides: { skipLlamaHealthCheck: true, llamaComplete: async () => { throw Error("No inference"); } },
      handlers: { onAgentEvent: e => sinks.push(e), logSinks: [e => { sinks.push(e); }], traceSinks: [e => { sinks.push(e); }],
        onApprovalRequest: r => {
          sinks.push(approvalRequestPayload(r, runtime!.approvals));
          runtime!.approvals.resolve({ approvalId: r.approvalId, approved: !r.oneShot });
        } } });
    const active = runtime, session = active.createSession({ persist: false });
    const command = () => active.runScenario!(session, "save flow.json", {
      present: text => sinks.push(text), requestParameter: async () => sentinel,
    }, new AbortController().signal);
    writeFileSync(file, JSON.stringify(original));
    expect((await command()).ok).toBe(true);
    writeFileSync(file, JSON.stringify({ ...updated, steps: [...updated.steps, { kind: "type", target: { role: "textbox", name: sentinel }, text: sentinel }] }));
    const result = await command();
    expect(result.ok).toBe(false);
    active.sessionStore.save(session);
    sinks.push(result, active.sessionStore.load(session.id));
    expect(JSON.stringify(sinks)).toContain("Old SHA-256");
    await active.shutdown(); runtime = undefined;
    expect(JSON.stringify(sinks)).not.toContain(sentinel);
    for (const item of readdirSync(state, { recursive: true, withFileTypes: true }))
      if (item.isFile()) expect(readFileSync(join(item.parentPath, item.name)).includes(Buffer.from(sentinel))).toBe(false);
  } finally {
    await runtime?.shutdown(); vi.unstubAllEnvs(); resetConfigCache();
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

import { beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import { approvalRequestPayload } from "../../../sidecar/approval-payload.js";
import { maskSecrets } from "../../../error-reporting/secret-detector.js";
import { createLinuxScreenControl, type LinuxScreenControlDependencies } from "./screen-linux-control.js";
import type { ToolContext } from "../../tool-registry.js";
const target = { sessionId: "fixture", appId: "ordinary.editor", generation: "window:1", pid: 12345, window: 0 };
const element = { path: [0], role: "push button", name: "Incrementa città" };
const observation = { processKey: "b".repeat(64), windowKey: "/own/window/1", elementKey: "/own/button/1", role: "push button", name: element.name, nameHash: "a".repeat(64), sensitive: false, enabled: true };
let ctx: ToolContext, deps: LinuxScreenControlDependencies, requests: ApprovalRequest[], payloads: unknown[], deny: boolean;
beforeEach(() => {
  requests = []; payloads = []; deny = false;
  ctx = { sessionId: "fixture", workingDir: "/project with spaces/nested", stepIndex: 0, signal: new AbortController().signal };
  const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: !deny, grant: "category" }); } });
  deps = { enabled: true, platform: () => "linux", target: vi.fn(() => ({ ...target })), approval: { approvalRequired: true, approvals: gate }, identity: vi.fn(async () => "native-birth-owner-exe"), inspect: vi.fn(async () => ({ ...observation })), invoke: vi.fn(async () => true) };
});
it.each([undefined, false])("keeps control enabled=%s inert before native access or consent and accepts explicit opt-in", async enabled => {
  deps.enabled = enabled; await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(/disabled/);
  for (const fn of [deps.target, deps.identity, deps.inspect, deps.invoke]) expect(fn).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  deps.enabled = true; expect(await createLinuxScreenControl(deps).click(element, ctx)).toEqual({ kind: "click", element, completion: "completed", untrusted: true });
});
it.each([1, 2, 3, 4, 5])("requires two explicit one-shot screen_control decisions for two actions at level %i", async level => {
  deps.approval.approvals.setLevel(level); const control = createLinuxScreenControl(deps);
  await control.click(element, ctx); await control.click(element, ctx);
  expect(requests).toHaveLength(2); expect(deps.invoke).toHaveBeenCalledTimes(2);
  for (const request of requests) expect(request).toMatchObject({ category: "screen_control", askEveryLevel: true, oneShot: true });
});
it("keeps human Deny binding with smart-low, with ordinary recovery in a fresh human turn", async () => {
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert" })); deps.approval.approvals.setRiskReviewer({ enabled: () => true, review });
  const control = createLinuxScreenControl(deps); deny = true; await expect(control.click(element, ctx)).rejects.toThrow();
  deny = false; await expect(control.click(element, ctx)).rejects.toThrow(); expect(deps.invoke).not.toHaveBeenCalled(); expect(requests).toHaveLength(1); expect(review).not.toHaveBeenCalled();
  deps.approval.approvals.clearSessionGrants(ctx.sessionId); await control.click(element, ctx); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it.each(["process", "window", "role", "path", "name", "sensitive", "enabled", "host-selection"])("rechecks %s after consent without mutation and permits a fresh ordinary choice", async change => {
  let probes = 0;
  if (change === "process") deps.identity = vi.fn(async () => ++probes === 1 ? "birth1" : "birth2");
  else if (change === "host-selection") deps.target = vi.fn(() => ({ ...target, generation: ++probes === 1 ? "window:1" : "window:2" }));
  else deps.inspect = vi.fn(async () => {
    if (++probes === 1) return { ...observation };
    return { ...observation, ...(change === "window" ? { windowKey: "/own/window/2" } : change === "path" ? { elementKey: "/own/button/2" } : change === "name" ? { name: "changed" } : change === "role" ? { role: "entry" } : change === "sensitive" ? { sensitive: true } : { enabled: false }) };
  });
  await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(/human|changed/i); expect(deps.invoke).not.toHaveBeenCalled();
  deps.identity = async () => "ordinary"; deps.target = () => ({ ...target }); deps.inspect = async () => ({ ...observation });
  await createLinuxScreenControl(deps).click(element, ctx); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it.each(["password text", "API key", "secret token"])("refuses sensitive %s before approval or action and accepts an ordinary button", async label => {
  deps.inspect = async () => ({ ...observation, ...(label === "password text" ? { role: label, sensitive: true } : { name: label }) });
  await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(/human/i); expect(requests).toEqual([]); expect(deps.invoke).not.toHaveBeenCalled();
  deps.inspect = async () => ({ ...observation }); await createLinuxScreenControl(deps).click(element, ctx); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it("cancels before action and never retries an uncertain mutation", async () => {
  const controller = new AbortController(); ctx.signal = controller.signal; deps.inspect = async () => { controller.abort(); return observation; };
  await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(); expect(deps.invoke).not.toHaveBeenCalled();
  ctx.signal = new AbortController().signal; deps.inspect = async () => observation;
  deps.invoke = vi.fn(async () => { throw Error("Inert provider failure"); });
  const result = await createLinuxScreenControl(deps).click(element, ctx); expect(result.completion).toBe("uncertain"); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it.each(["sensitive", "disabled", "name"])("refuses an initially %s element before consent and accepts a fresh ordinary choice", async state => {
  deps.inspect = async () => ({ ...observation, ...(state === "sensitive" ? { sensitive: true } : state === "disabled" ? { enabled: false } : { name: "Another ordinary button" }) });
  await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(/human/i); expect(deps.invoke).not.toHaveBeenCalled(); expect(requests).toEqual([]);
  deps.inspect = async () => ({ ...observation }); await createLinuxScreenControl(deps).click(element, ctx); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it("cancels at the last element recheck without invoking an action, then accepts ordinary input", async () => {
  const controller = new AbortController(); ctx.signal = controller.signal; let probes = 0;
  deps.inspect = async () => { if (++probes === 2) controller.abort(); return { ...observation }; };
  await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(); expect(deps.invoke).not.toHaveBeenCalled();
  ctx.signal = new AbortController().signal; deps.inspect = async () => ({ ...observation });
  await createLinuxScreenControl(deps).click(element, ctx); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it("masks every approval projection and returns only semantic metadata, never native IDs or field values", async () => {
  vi.stubEnv("OPENAI_API_KEY", "InertControlSentinel71"); ctx.workingDir += "/InertControlSentinel71";
  try {
    const masked = { ...element, name: maskSecrets("InertControlSentinel71", [{ label: "OPENAI_API_KEY", value: "InertControlSentinel71" }]) };
    deps.inspect = async () => ({ ...observation, name: "InertControlSentinel71" });
    const result = await createLinuxScreenControl(deps).click(masked, ctx);
    expect(JSON.stringify({ requests, payloads, result })).not.toContain("InertControlSentinel71");
    expect(Object.keys(result).sort()).toEqual(["completion", "element", "kind", "untrusted"]);
    expect(Object.keys(result.element).sort()).toEqual(["name", "path", "role"]);
    expect(JSON.stringify(result)).not.toContain("/own/");
  } finally { vi.unstubAllEnvs(); }
});
it.each(["win32", "darwin"])("refuses unsupported %s before native access and accepts Linux", async platform => {
  deps.platform = () => platform; await expect(createLinuxScreenControl(deps).click(element, ctx)).rejects.toThrow(/Linux/); expect(deps.inspect).not.toHaveBeenCalled();
  deps.platform = () => "linux"; await createLinuxScreenControl(deps).click(element, ctx); expect(deps.invoke).toHaveBeenCalledTimes(1);
});
it("keeps ordinary host targets usable when property order changes", async () => {
  let probes = 0;
  deps.target = () => ++probes === 1 ? { ...target } : { window: target.window, pid: target.pid, generation: target.generation, appId: target.appId, sessionId: target.sessionId };
  expect((await createLinuxScreenControl(deps).click(element, ctx)).completion).toBe("completed");
});
it("accepts ordinary secretary and tokenization labels without mistaking word fragments for credentials", async () => {
  for (const name of ["Secretary city", "Start tokenization"]) {
    deps.inspect = async () => ({ ...observation, name });
    expect((await createLinuxScreenControl(deps).click({ ...element, name }, ctx)).completion).toBe("completed");
  }
});
it("retains the captured secret mask if environment credentials change while consent is pending", async () => {
  vi.stubEnv("OPENAI_API_KEY", "InertControlSentinel71"); ctx.workingDir += "/InertControlSentinel71";
  try {
    const gate = new ApprovalGate({ level: 5, emit: request => { vi.stubEnv("OPENAI_API_KEY", ""); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: true }); } });
    deps.approval.approvals = gate; await createLinuxScreenControl(deps).click(element, ctx);
    expect(JSON.stringify(payloads)).not.toContain("InertControlSentinel71");
  } finally { vi.unstubAllEnvs(); }
});

it.each(["identity throws", "selection throws", "invocation false", "identity changed"])("keeps completion uncertain when the post-click %s", async failure => {
  let identities = 0, selections = 0;
  deps.identity = async () => {
    if (++identities === 3) { if (failure === "identity throws") throw Error("Own process exited"); if (failure === "identity changed") return "changed"; }
    return "native-birth-owner-exe";
  };
  deps.target = () => { if (++selections === 3 && failure === "selection throws") throw Error("Own selection disappeared"); return { ...target }; };
  deps.invoke = vi.fn(async () => failure !== "invocation false");
  expect((await createLinuxScreenControl(deps).click(element, ctx)).completion).toBe("uncertain");
  expect(deps.invoke).toHaveBeenCalledTimes(1);
  deps.identity = async () => "ordinary"; deps.target = () => ({ ...target }); deps.invoke = vi.fn(async () => true);
  expect((await createLinuxScreenControl(deps).click(element, ctx)).completion).toBe("completed");
});
it.each(["Pass\u200bword", "P\u0430ssword", "Ｐａｓｓｗｏｒｄ", "Passwort", "mot de passe", "пароль", "contraseña", "senha", "chiave API"])("refuses sensitive Unicode/multilingual label %s and accepts Salva", async name => {
  deps.inspect = async () => ({ ...observation, name });
  await expect(createLinuxScreenControl(deps).click({ ...element, name }, ctx)).rejects.toThrow(/human/i);
  expect(requests).toEqual([]); expect(deps.invoke).not.toHaveBeenCalled();
  deps.inspect = async () => ({ ...observation, name: "Salva" });
  expect((await createLinuxScreenControl(deps).click({ ...element, name: "Salva" }, ctx)).completion).toBe("completed");
});
it.each(["Salva", "Сохранить", "Guardar", "Passwortliste", "Tokenization", "Secretary city"])("keeps ordinary Unicode label %s accepted", async name => {
  deps.inspect = async () => ({ ...observation, name });
  expect((await createLinuxScreenControl(deps).click({ ...element, name }, ctx)).completion).toBe("completed");
});

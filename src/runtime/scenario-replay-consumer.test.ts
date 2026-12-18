/** Simulated: production replay/tools/approval funnel with an agent-backend fixture. */
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../approval/approval-gate.js";
import { approvalRequestPayload } from "../sidecar/approval-payload.js";
import { createScenarioReplay, SCENARIO_REPLAY_LIMITS, type ScenarioReplayDependencies } from "../tools/browser/scenario-replay.js";
import type { ToolContext } from "../tools/tool-registry.js";
import type { ScenarioContract, ScenarioStep } from "../tools/browser/scenario-contract.js";
import { setOfflineNetwork, resetOfflineNetworkForTests } from "../llm/offline-network.js";
const sentinel = "InertScenarioSentinel987654";
const url = "http://127.0.0.1:1234/";
let deps: ScenarioReplayDependencies, ctx: ToolContext, scenario: ScenarioContract, child: any, requests: ApprovalRequest[], payloads: unknown[], sinks: unknown[];
let deny: string | undefined, names: string[], secrets: { label: string; value: string }[], trusted: boolean;
beforeEach(() => {
  requests = []; payloads = []; sinks = []; names = ["Send"]; secrets = []; deny = undefined; trusted = true;
  scenario = { version: 1, name: "ordinary", createdAt: "2026-12-13T00:00:00.000Z", params: [], steps: [{ kind: "navigate", url }, { kind: "click", target: { role: "button", name: "Send" } }, { kind: "navigate", url: url + "done" }] };
  ctx = { sessionId: "ordinary", workingDir: "D:/project with spaces città/subproject", stepIndex: 0, signal: new AbortController().signal };
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: request.tool !== deny }); } });
  child = {
    ensureReady: vi.fn(async () => {}), shutdown: vi.fn(async () => { secrets = []; }),
    scenarioCheckedState: async (_role: string, _name: string, _url: string, explicit?: string) => explicit,
    scenarioReplayDownloadAttempts: () => 0, scenarioReplaySecrets: () => secrets, retainScenarioSecret: (value: string) => secrets.push({ label: "scenario", value }),
    currentUrl: vi.fn(async () => url), hasRef: vi.fn(async () => true),
    snapshot: vi.fn(async () => ({ url, title: "ordinary", digest: "snapshot", refs: ["e1", "e2"], text: names.map((name, i) => `- button [ref=e${i + 1}]: ${name}`).join("\n") + '\n- textbox [ref=e9]: City\n' + (secrets[0]?.value ?? "") })),
    tabs: vi.fn(async () => ({ tabs: [{ index: 0, url, title: "ordinary", active: true }] })),
    describeRef: vi.fn(async (ref: string) => ref === "e9" ? ({ role: "textbox", name: "City", tag: "input", type: "password", inputType: "password", pageUrl: url }) : ({ role: "button", name: names[Number(ref.slice(1)) - 1], tag: "button", isSubmit: true, pageUrl: url })),
    navigate: vi.fn(async (input: { url: string; redirectGuard?: (url: string) => Promise<void> }) => ({ url: input.url, title: "ordinary" })),
    click: vi.fn(async () => ({ clickedRef: "e1" })), type: vi.fn(async (input: { text: string }) => ({ typedLength: input.text.length })),
  };
  const backend = { ...child, scenarioReplayAllowed: () => true, createScenarioReplaySession: vi.fn(async () => child) };
  deps = { backend: backend as never, store: { get: vi.fn(async () => ({ scenario, hash: "a".repeat(64), trusted })) } as never,
    dangerous: { approvalRequired: true, approvals: gate }, policy: { blockedDomains: [], allowedDomains: ["127.0.0.1"] },
    checkRead: vi.fn(async () => null), onDispatch: (name, args) => { sinks.push([name, args]); }, dispatchGuard: (name, args) => { sinks.push([name, args]); return null; }, onUntrustedOutput: source => { sinks.push(source); }, requestParameter: async () => sentinel };
});
afterEach(() => { resetOfflineNetworkForTests(); vi.useRealTimers(); });
const run = () => createScenarioReplay(deps).run("ordinary", ctx);
const safe = (result?: unknown) => expect(JSON.stringify({ requests, payloads, sinks, result, scenario })).not.toContain(sentinel);
it("accepts ordinary navigation/click through real tools, scoped callbacks and live approval projection", async () => {
  const result = await run(); expect(result.completed).toBe(3); expect(child.click).toHaveBeenCalledTimes(1); expect(child.shutdown).toHaveBeenCalledTimes(1);
  expect(payloads.some((value: any) => value.tool === "browser.click" && value.category === "browser_commit")).toBe(true); expect(result.untrusted).toBe(true);
});
it("a denial stops later steps and ordinary approval permits human retry", async () => {
  deny = "browser.click"; await expect(run()).rejects.toThrow(); expect(child.navigate).toHaveBeenCalledTimes(1); expect(child.click).not.toHaveBeenCalled();
  deny = undefined; deps.dangerous.approvals.clearSessionGrants(ctx.sessionId); expect((await run()).completed).toBe(3);
});
it("refuses an ambiguous live target without acting, and accepts a unique ordinary target", async () => {
  names = ["Send", "Send"]; await expect(run()).rejects.toThrow(); expect(child.click).not.toHaveBeenCalled(); names = ["Send"]; expect((await run()).completed).toBe(3);
});
it.each(["personal", "policy"])("refuses %s browser ownership and accepts the agent fixture", async kind => {
  if (kind === "personal") deps.backend.scenarioReplayAllowed = () => false; else deps.policy = { ...deps.policy, userProfile: true };
  await expect(run()).rejects.toThrow(/agent-owned/); expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
  deps.backend.scenarioReplayAllowed = () => true; deps.policy = { ...deps.policy, userProfile: false }; expect((await run()).completed).toBe(3);
});
it.each(["blocked", "offline", "egress"])("refuses %s URL admission before navigate and accepts ordinary use", async kind => {
  if (kind === "blocked") deps.policy = { blockedDomains: ["127.0.0.1"], allowedDomains: [] };
  if (kind === "offline") { setOfflineNetwork(true); scenario.steps[0] = { kind: "navigate", url: "https://example.test/" }; }
  if (kind === "egress") deps.dispatchGuard = () => Error("folder refuses browser egress");
  await expect(run()).rejects.toThrow(); expect(child.navigate).not.toHaveBeenCalled();
  resetOfflineNetworkForTests(); deps.policy = { blockedDomains: [], allowedDomains: ["127.0.0.1"] }; deps.dispatchGuard = () => null; scenario.steps[0] = { kind: "navigate", url }; expect((await run()).completed).toBe(3);
});
it("changed trust between steps stops subsequent actions and fresh trust permits ordinary use", async () => {
  child.navigate.mockImplementationOnce(async (input: { url: string }) => { trusted = false; return { url: input.url, title: "ordinary" }; });
  await expect(run()).rejects.toThrow(/trust|changed/); expect(child.click).not.toHaveBeenCalled(); trusted = true; expect((await run()).completed).toBe(3);
});
function parameter() { scenario.params = [{ name: "credential", secret: true }]; scenario.steps = [{ kind: "navigate", url }, { kind: "type", target: { role: "textbox", name: "City" }, param: "credential" }]; }
it("keeps secret parameters out of trace/approval payload/store/result sinks and uses browser_secret", async () => {
  parameter(); const result = await run(); expect(child.type).toHaveBeenCalledTimes(1);
  expect(requests.some(r => r.category === "browser_secret")).toBe(true); safe(result);
});
it("cancelled parameter never types or enters any sink; ordinary input remains usable", async () => {
  parameter(); deps.requestParameter = async () => null; await expect(run()).rejects.toThrow(); expect(child.type).not.toHaveBeenCalled(); safe();
  deps.requestParameter = async () => sentinel; expect((await run()).completed).toBe(2); safe();
});
it("late parameter after the five-minute deadline never reaches type, trace, payload or store", async () => {
  vi.useFakeTimers(); parameter(); let answer!: (value: string) => void; let entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; }); deps.requestParameter = () => { entered(); return new Promise(resolve => { answer = resolve; }); };
  const pending = run(); const rejected = expect(pending).rejects.toThrow(/cancelled|time limit/); await ready;
  await vi.advanceTimersByTimeAsync(SCENARIO_REPLAY_LIMITS.parameterInputMs); await rejected; answer(sentinel); await Promise.resolve();
  expect(child.type).not.toHaveBeenCalled(); safe(); expect(child.shutdown).toHaveBeenCalled();
});
it("enforces 200 steps while permitting exactly 200 ordinary steps", async () => {
  scenario.steps = Array.from({ length: 201 }, () => ({ kind: "navigate", url }) as ScenarioStep); await expect(run()).rejects.toThrow(); expect(child.navigate).not.toHaveBeenCalled();
  scenario.steps.pop(); expect((await run()).completed).toBe(200);
});
it("bounds Unicode output to 16 KiB with whole lines and central host-secret masking", async () => {
  scenario.steps = []; deps.knownSecrets = () => [{ label: "host-credential", value: sentinel }];
  child.snapshot.mockResolvedValue({ url, title: "ordinary", digest: "snapshot", refs: [], text: sentinel + "\n" + Array(400).fill("città 界".repeat(20)).join("\n") });
  const result = await run(); expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(16384); expect(result.text).toContain("truncated"); safe(result);
});
it("cancels the turn and releases only the replay child, without an automatic retry", async () => {
  const controller = new AbortController(); ctx.signal = controller.signal;
  child.navigate.mockImplementationOnce(async () => { controller.abort(); return { url, title: "ordinary" }; });
  await expect(run()).rejects.toThrow(/cancelled/); expect(child.click).not.toHaveBeenCalled(); expect(child.shutdown).toHaveBeenCalled(); expect(child.navigate).toHaveBeenCalledTimes(1);
});
it("enforces the fixed 60-second execution ceiling and cleans up a blocked backend", async () => {
  vi.useFakeTimers(); let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  child.navigate.mockImplementationOnce(async () => { entered(); await new Promise<void>(resolve => { release = resolve; }); return { url, title: "ordinary" }; });
  child.shutdown.mockImplementation(async () => { release?.(); secrets = []; });
  const pending = run(), rejected = expect(pending).rejects.toThrow(/cancelled|time limit/); await ready;
  await vi.advanceTimersByTimeAsync(SCENARIO_REPLAY_LIMITS.totalMs); await rejected;
  expect(child.click).not.toHaveBeenCalled(); expect(child.shutdown).toHaveBeenCalled();
});

it("ordinary non-secret parameters may appear in approval previews and the returned page", async () => {
  scenario.params = [{ name: "city", secret: false }];
  scenario.steps = [{ kind: "navigate", url }, { kind: "type", target: { role: "textbox", name: "City" }, param: "city", pressEnter: true }];
  child.describeRef.mockResolvedValue({ role: "textbox", name: "City", tag: "input", type: "text", inputType: "text", inForm: true, editable: true, pageUrl: url });
  child.snapshot.mockImplementation(async () => ({ url, title: "ordinary", digest: "snapshot", refs: ["e9"], text: '- textbox [ref=e9]: City\n' + (child.type.mock.calls.length ? sentinel : "") }));
  const result = await run(); expect(result.text).toContain(sentinel); expect(sinks.some(value => JSON.stringify(value).includes(sentinel))).toBe(true);
  expect(requests.some(r => r.category === "browser_commit" && r.preview?.includes(sentinel))).toBe(true);
});

const box = '- checkbox "Salvato" [ref=e1]';
function checkPage(text: string | (() => string), state = "checked", timeoutMs = 30) {
  scenario.steps = [{ kind: "check", target: { role: "checkbox", name: "Salvato" }, state, timeoutMs } as ScenarioStep];
  child.snapshot.mockImplementation(async () => ({ url, title: "ordinary", digest: "snapshot", refs: ["e1"], text: typeof text === "string" ? text : text() }));
}
it.each([["checked", "[checked]"], ["unchecked", "[checked=false]"]])("reads %s only", async (state, flag) => {
  checkPage(box + " " + flag, state, 1000);
  const result = await run();
  expect(result).toMatchObject({ completed: 1, checks: ["passo 1: verifica superata"] });
  expect(child.click).not.toHaveBeenCalled(); expect(child.navigate).not.toHaveBeenCalled(); expect(child.describeRef).not.toHaveBeenCalled();
  safe(result);
});
it.each([["checked","[checked=mixed]"],["unchecked","[checked=mixed]"],["unchecked","[checked]"],["checked","[checked=false]"]])("never passes %s with %s", async (state, flag) => {
  checkPage(box + " " + flag, state);
  scenario.steps.push({ kind: "navigate", url });
  await expect(run()).rejects.toThrow("passo 1: verifica fallita (atteso " + state + ")");
  expect(child.navigate).not.toHaveBeenCalled();
});
it.each([box.replace("Salvato","Saved"), box + "\n" + box.replace("e1","e2"), '- button "Salvato" [ref=e1]', '- checkbox "Salvato [checked]" [ref=e1]'])("refuses ambiguous or changed %s", async text => {
  checkPage(text);
  await expect(run()).rejects.toThrow("passo 1: bersaglio mancante o ambiguo");
});
it.each(["missing flag","bad snapshot"])("asks the human for %s", async mode => {
  checkPage(box, "unchecked");
  if (mode === "bad snapshot") child.snapshot.mockRejectedValue(Error(sentinel));
  else child.scenarioCheckedState = vi.fn(async () => undefined);
  await expect(run()).rejects.toThrow("passo 1: non verificabile");
  safe();
});
it.each(["within","late","revoked","cancelled"])("bounded poll %s", async mode => {
  vi.useFakeTimers();
  const controller = new AbortController(); ctx.signal = controller.signal;
  let changed = false;
  checkPage(() => box + (changed ? " [checked]" : " [checked=false]"), "checked", 300);
  setTimeout(() => {
    if (mode === "cancelled") controller.abort();
    if (mode === "revoked") trusted = false;
    changed = true;
  }, mode === "late" ? 350 : 50);
  const pending = run();
  const assertion = mode === "within" ? expect(pending).resolves.toMatchObject({ completed: 1 })
    : expect(pending).rejects.toThrow(mode === "late" ? /verifica fallita/ : mode === "revoked" ? /fresh trust/ : /cancelled/);
  await Promise.all([assertion, vi.advanceTimersByTimeAsync(500)]);
  expect(child.snapshot.mock.calls.length).toBeLessThan(8);
  expect(child.shutdown).toHaveBeenCalled();
});
it("rejects check in screen replay before launching a browser", async () => {
  checkPage(box); scenario.steps.unshift({ kind: "screen" });
  await expect(run()).rejects.toThrow(/check.*screen/);
  expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
});

it("bounds a stalled snapshot by check timeout and leaves no pending poll", async () => {
  vi.useFakeTimers();
  checkPage(box, "checked", 200);
  child.snapshot.mockImplementation(async () => new Promise(() => {}));
  const result = run().catch(error => error);
  await vi.advanceTimersByTimeAsync(201);
  expect(child.shutdown).toHaveBeenCalled();
  expect((await result).message).toContain("passo 1: non verificabile");
  expect(vi.getTimerCount()).toBe(0);
});
it.each(["… [truncated ARIA tree]", '- checkbox "Salvato"', "junk"])("unreadable tree %s", async text => {
  checkPage(text);
  await expect(run()).rejects.toThrow("passo 1: non verificabile");
});
it("only reads missing state through the exact replay backend", async () => {
  checkPage(box, "unchecked", 1000);
  child.scenarioCheckedState = vi.fn(async () => "unchecked");
  expect((await run()).completed).toBe(1);
  expect(child.scenarioCheckedState).toHaveBeenCalledWith("checkbox", "Salvato", url);
  expect(child.click).not.toHaveBeenCalled();
});

it("keeps the last contrary state if the next poll crosses the deadline", async () => {
  vi.useFakeTimers();
  checkPage(box, "checked", 200);
  child.snapshot.mockResolvedValueOnce({ url, title: "", digest: "a", refs: ["e1"], text: box + " [checked=false]" })
    .mockImplementation(async () => new Promise(() => {}));
  const result = run().catch(error => error);
  await vi.advanceTimersByTimeAsync(201);
  expect((await result).message).toContain("passo 1: verifica fallita (atteso checked)");
});

it.each(["within", "late", "duplicate", "abort"])("waits only for missing targets: %s", async mode => {
  vi.useFakeTimers();
  const controller = new AbortController(); ctx.signal = controller.signal;
  let visible = false;
  checkPage(() => visible ? box + " [checked]" : mode === "duplicate" ? box + "\n" + box.replace("e1", "e2") : '- button "Save" [ref=e2]', "checked", 450);
  setTimeout(() => { visible = true; if (mode === "abort") controller.abort(); }, mode === "late" ? 451 : 50);
  const pending = run();
  const assertion = mode === "within" ? expect(pending).resolves.toMatchObject({ completed: 1 }) :
    expect(pending).rejects.toThrow(mode === "abort" ? /cancelled/ : /passo 1: bersaglio mancante o ambiguo/);
  await vi.advanceTimersByTimeAsync(1);
  expect(child.shutdown).toHaveBeenCalledTimes(mode === "duplicate" ? 1 : 0);
  await vi.advanceTimersByTimeAsync(500); await assertion;
  expect(child.snapshot).toHaveBeenCalledTimes(mode === "duplicate" || mode === "abort" ? 1 : 3);
  expect(vi.getTimerCount()).toBe(0);
});

it("bounds 30 seconds of guarded dispatches", async () => {
  vi.useFakeTimers();
  const times: number[] = [];
  deps.dispatchGuard = vi.fn(() => null);
  checkPage(() => { times.push(performance.now()); return box + " [checked=false]"; }, "checked", 30000);
  const assertion = expect(run()).rejects.toThrow(/verifica fallita/);
  await vi.advanceTimersByTimeAsync(30001); await assertion;
  expect(times).toHaveLength(62);
  expect(times.slice(0, 7)).toEqual([0, 100, 300, 600, 1000, 1500, 2000]);
  expect(deps.checkRead).toHaveBeenCalledTimes(times.length);
  expect(deps.dispatchGuard).toHaveBeenCalledTimes(times.length);
  expect(vi.mocked(deps.store.get).mock.calls.length).toBeGreaterThanOrEqual(times.length * 3);
});

it.each(["checked", "unknown"] as const)("warns on %s only after an action", async state => {
  vi.useFakeTimers();
  const warning = "un'azione potrebbe essere già stata completata in parte";
  const click = scenario.steps[1]!;
  checkPage(() => '- button [ref=e2]: Send\n' + box + (state === "checked" ? " [checked=false]" : ""));
  const failure = async () => {
    const pending = run().catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(50); return pending;
  };
  scenario.steps.unshift({ kind: "navigate", url });
  const first = await failure();
  expect(first).toContain("passo 2:"); expect(first).not.toContain(warning);
  scenario.steps.splice(1, 0, click); names = ["other", "Send"];
  const second = await failure();
  expect(second).toContain("passo 3:"); expect(second).toContain(warning);
  expect(child.click).toHaveBeenCalledTimes(1); safe(second);
});

it.each(["missing", "ambiguous"])("handles %s from the frame lookup", async disposition => {
  vi.useFakeTimers();
  checkPage(box, "unchecked", 300);
  child.scenarioCheckedState = vi.fn(async () => disposition);
  const assertion = expect(run()).rejects.toThrow(/bersaglio mancante o ambiguo/);
  await vi.advanceTimersByTimeAsync(301); await assertion;
  expect(child.scenarioCheckedState).toHaveBeenCalledTimes(disposition === "missing" ? 2 : 1);
});

it.each(["invalid", "escape", "correct"])("validates private typed input before any page action, %s", async mode => {
  parameter();
  scenario.params = [{ name: "credential", secret: true, type: "code", charset: "alnum" }];
  const invalid = "Invalid_Sentinel_3208";
  const prompts: unknown[] = [];
  deps.requestParameter = async p => {
    prompts.push(p);
    if (mode === "escape") return null;
    return mode === "correct" && prompts.length === 3 ? sentinel : invalid;
  };
  if (mode === "correct") {
    const result = await run();
    expect(child.type).toHaveBeenCalledWith(expect.objectContaining({ text: sentinel }));
    expect(requests.some(r => r.category === "browser_secret")).toBe(true);
    safe(result);
  } else {
    await expect(run()).rejects.toThrow(mode === "escape" ? /cancel/i : /human/i);
    expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
    expect(child.navigate).not.toHaveBeenCalled();
    expect(child.type).not.toHaveBeenCalled();
  }
  expect(prompts).toHaveLength(mode === "escape" ? 1 : 3);
  if (prompts.length > 1) expect(prompts[1]).toMatchObject({ invalid: true });
  safe(prompts);
  expect(JSON.stringify({ prompts, payloads, sinks, requests, scenario })).not.toContain(invalid);
});

it("keeps typed answers per occurrence and rechecks content after preflight", async () => {
  parameter();
  scenario.params = [{ name: "credential", secret: true, type: "text" }];
  scenario.steps.push(scenario.steps[1]!);
  const values = [" one ", "two"];
  deps.requestParameter = async () => values.shift()!;
  expect((await run()).completed).toBe(3);
  expect(child.type.mock.calls.map(([input]: [{ text: string }]) => input.text)).toEqual([" one ", "two"]);
  child.navigate.mockClear();
  deps.requestParameter = async () => { trusted = false; return "three"; };
  await expect(run()).rejects.toThrow(/trust/);
  expect(child.navigate).not.toHaveBeenCalled();
});

it.each(["pass", "ambiguous", "revoke", "cancel", "secret", "screen", "unreadable"])(
  "text replay guards and private output %s", async mode => {
    const controller = new AbortController();
    ctx.signal = controller.signal;
    scenario.steps[2] = { kind: "text", text: "Ordine salvato" };
    if (mode === "secret") deps.knownSecrets = () => [{ label: "key", value: "Ordine salvato", exact: true }];
    if (mode === "screen") scenario.steps.push({ kind: "screen" });
    child.scenarioTextState = vi.fn(async () => {
      if (mode === "revoke") trusted = false;
      if (mode === "cancel") controller.abort();
      if (mode === "unreadable") throw Error(sentinel);
      return mode === "ambiguous" ? "ambiguous" : "present";
    });
    child.snapshot.mockResolvedValue({ url, title: "", digest: "snapshot", refs: ["e1"], text: "- button [ref=e1]: Send\n" + sentinel });
    const outcome = await run().then(result => result, error => String(error.message));
    safe(outcome);
    if (mode === "secret" || mode === "screen") {
      expect(outcome).toMatch(mode === "secret" ? /confidential data/ : /text is unavailable in screen/);
      expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
      return;
    }
    expect(child.click).toHaveBeenCalledOnce();
    expect(child.shutdown).toHaveBeenCalled();
    expect(child.scenarioTextState).toHaveBeenCalledOnce();
    if (mode === "pass") expect(outcome).toMatchObject({ completed: 3, text: "", checks: ["passo 3: verifica superata"] });
    else if (mode === "ambiguous" || mode === "unreadable")
      expect(outcome).toMatch(/^passo 3: (testo ambiguo o presente in un frame|non verificabile, chiedi all’umano)\. Attenzione/);
    else expect(outcome).toMatch(/cancelled|trust|changed/);
  });

it.each(["pass", "ambiguous", "revoke", "cancel", "secret", "screen", "unreadable"])(
  "value replay guards and private output %s", async mode => {
    const controller = new AbortController();
    ctx.signal = controller.signal;
    scenario.steps[2] = { kind: "value", target: { role: "textbox", name: "City" }, value: "Ordine salvato" };
    if (mode === "secret") deps.knownSecrets = () => [{ label: "key", value: "Ordine salvato", exact: true }];
    if (mode === "screen") scenario.steps.push({ kind: "screen" });
    child.scenarioValueState = vi.fn(async () => {
      if (mode === "revoke") trusted = false;
      if (mode === "cancel") controller.abort();
      if (mode === "unreadable") throw Error(sentinel);
      return mode === "ambiguous" ? "ambiguous" : "present";
    });
    child.snapshot.mockResolvedValue({ url, title: "", digest: "snapshot", refs: ["e1"], text: "- button [ref=e1]: Send\n" + sentinel });
    const outcome = await run().then(result => result, error => String(error.message));
    safe(outcome);
    if (mode === "secret" || mode === "screen") {
      expect(outcome).toMatch(mode === "secret" ? /dati riservati/ : /value is unavailable in screen/);
      expect(deps.backend.createScenarioReplaySession).not.toHaveBeenCalled();
      return;
    }
    expect(child.click).toHaveBeenCalledOnce();
    expect(child.shutdown).toHaveBeenCalled();
    expect(child.scenarioValueState).toHaveBeenCalledOnce();
    if (mode === "pass") expect(outcome).toMatchObject({ completed: 3, text: "", checks: ["passo 3: verifica superata"] });
    else if (mode === "ambiguous" || mode === "unreadable")
      expect(outcome).toMatch(/^passo 3: (ambiguo|non verificabile, chiedi all’umano)\. Attenzione/);
    else expect(outcome).toMatch(/cancelled|trust|changed/);
  });

it.each([[{ type: "text" }, sentinel], [{ type: "integer" }, "0003"], [{ type: "decimal", separator: "," }, "3,50"],
  [{ type: "code", charset: "alnum" }, sentinel]] as const)("type then value reuses one private answer %#", async (fields, answer) => {
  const target = { role: "textbox", name: "City" } as const;
  scenario.params = [{ ...fields, name: "qty", secret: false }];
  scenario.steps = [{ kind: "navigate", url }, { kind: "type", target, param: "qty" }, { kind: "value", target, param: "qty" }];
  names = [];
  child.describeRef.mockResolvedValue({ ...target, tag: "input", type: "text", inputType: "text", editable: true, pageUrl: url });
  deps.requestParameter = vi.fn(async () => answer);
  child.scenarioValueState = vi.fn(async (_target, expected) => expected === answer ? "present" : undefined);
  const result = await run();
  expect(deps.requestParameter).toHaveBeenCalledOnce();
  expect(child.type).toHaveBeenCalledWith(expect.objectContaining({ text: answer }));
  expect(result).toMatchObject({ text: "", checks: ["passo 3: verifica superata"] });
  safe(result);
});
it("asks privately for a standalone field parameter and checks the live mask again after input", async () => {
  const target = { role: "searchbox", name: "City" } as const;
  scenario.params = [{ type: "text", name: "city", secret: false }];
  scenario.steps = [{ kind: "value", target, param: "city" }];
  child.scenarioValueState = vi.fn(async (_target, expected) => expected === sentinel ? "present" : undefined);
  const result = await run();
  expect(result.checks).toEqual(["passo 1: verifica superata"]);
  safe(result);
  scenario.steps.push({ kind: "value", target, value: "private-later" });
  deps.requestParameter = async () => {
    deps.maskOutput = () => "redacted";
    return sentinel;
  };
  await expect(run()).rejects.toThrow(/^dati riservati$/);
  expect(deps.backend.createScenarioReplaySession).toHaveBeenCalledOnce();
});

it("reports only the step and partial action warning when the field never appears", async () => {
  scenario.steps[2] = { kind: "value", target: { role: "textbox", name: "City" }, value: "Expected", timeoutMs: 250 };
  child.scenarioValueState = vi.fn(async () => "fieldMissing" as const);
  child.snapshot.mockResolvedValue({ url, title: "", digest: "snapshot", refs: ["e1"], text: "- button [ref=e1]: Send\n" + sentinel });
  const result = await run().then(() => "unexpected success", error => String(error.message));
  safe(result);
  expect(result).toBe("passo 3: campo non trovato. Attenzione, un'azione potrebbe essere già stata completata in parte.");
  expect(child.click).toHaveBeenCalledOnce();
  expect(child.shutdown).toHaveBeenCalled();
});

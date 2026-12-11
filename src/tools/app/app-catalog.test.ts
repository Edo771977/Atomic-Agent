import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { approvalRequestPayload } from "../../sidecar/approval-payload.js";
import { createToolsDefaults } from "../../config/tool-config.js";
import { createAppReader } from "./app-reader.js";
import { createAppWriter } from "./app-writer.js";
import { maskSecrets, knownSecretsFromEnv } from "../../error-reporting/secret-detector.js";
import { buildRunToolFilter } from "../../cli/run-tool-filter.js";
import { isWorkerVisibleTool } from "../fusion/worker-tool-policy.js";
import { runtimeLspToolFilter } from "../../agent/step/prompt-only-tool-filter.js";
import type { ToolContext } from "../tool-registry.js";

let root: string, ctx: ToolContext, gate: ApprovalGate, requests: ApprovalRequest[], payloads: unknown[], enabled: boolean, deny: boolean;
let beforeDecision: () => Promise<void>;
const secret = "InertNight15AppCredential7z";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "app UI città ")); enabled = true; deny = false; requests = []; payloads = []; beforeDecision = async () => {};
  ctx = { sessionId: "apps", workingDir: root, stepIndex: 0, signal: new AbortController().signal };
  gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); void (async () => { await beforeDecision(); gate.resolve({ approvalId: request.approvalId, approved: !deny, grant: "category" }); })(); } });
  vi.stubEnv("OPENAI_API_KEY", secret);
});
afterEach(async () => { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
async function fixture() {
  const { buildAppTools, createAppUiOpener, APP_TOOL_DESCRIPTORS } = await import("./app-tools.js");
  const approval = { approvals: gate, approvalRequired: true };
  const common = { stateDir: () => root, memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null };
  const reader = createAppReader({ ...common, maskOutput: value => maskSecrets(value, knownSecretsFromEnv()) }), writer = createAppWriter({ ...common, approval, lockIdentity: async () => ({ host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot" }) });
  const preview = vi.fn(async () => Buffer.from([255, 216, 255, 0])), close = vi.fn(async () => {});
  const render = vi.fn(async (_options: { id: string; html: string }) => ({ preview, close }));
  const deps = { enabled: () => enabled, reader, writer, approval, executablePath: () => "/usr/bin/chromium", platform: () => "linux", render };
  return { tools: buildAppTools(deps), open: createAppUiOpener(deps), writer, reader, render, preview, close, descriptors: APP_TOOL_DESCRIPTORS, deps };
}
const args = { id: "ordinary", name: "Ordinary city", html: "<p>Rome</p>" };
it("keeps apps disabled in persisted defaults", () => { expect(createToolsDefaults().apps?.enabled).toBe(false); });
it("keeps disabled catalog/UI inert before store, approval or renderer access", async () => {
  enabled = false; const f = await fixture(); expect(f.tools).toEqual([]); await expect(f.open("ordinary", ctx)).rejects.toThrow(/disabled/); expect(requests).toEqual([]); expect(f.render).not.toHaveBeenCalled(); expect(existsSync(join(root, "apps"))).toBe(false);
  enabled = true; await f.writer.create(args.id, args.name, args.html, ctx); expect((await f.open("ordinary", ctx)).mimeType).toBe("image/jpeg");
});
it("publishes closed schemas with runtime extra-field rejection and normal list/read/create/update", async () => {
  const f = await fixture(); expect(f.descriptors.map(d => d.name)).toEqual(["app.list", "app.read", "app.create", "app.update", "app.delete"]);
  await expect(f.tools.find(t => t.name === "app.list")!.run([] as never, ctx)).rejects.toThrow();
  for (const d of f.descriptors) expect(d.argsJsonSchema).toMatchObject({ type: "object", additionalProperties: false });
  for (const tool of f.tools) await expect(tool.run({ ...args, approved: true }, ctx)).rejects.toThrow();
  expect((await f.tools.find(t => t.name === "app.create")!.run(args, ctx)).status).toBe("ok");
  expect((await f.tools.find(t => t.name === "app.list")!.run({}, ctx)).summary).toContain("ordinary");
  expect((await f.tools.find(t => t.name === "app.read")!.run({ id: "ordinary" }, ctx)).summary).toContain("Rome");
  await f.tools.find(t => t.name === "app.update")!.run({ ...args, html: "<p>Paris</p>" }, ctx);
  expect(readFileSync(join(root, "apps/ordinary/index.html"), "utf8")).toContain("Paris");
});
it("requires exact headless names, excludes Fusion and runtime-origin turns, and retains ordinary reads", async () => {
  const f = await fixture();
  for (const tool of f.tools) {
    expect(isWorkerVisibleTool(tool.name)).toBe(false); expect(runtimeLspToolFilter()(tool.name)).toBe(false);
    for (const allow of [["app.*"], ["app.*", tool.name]]) { const filter = buildRunToolFilter(allow, []); if ("error" in filter) throw Error(filter.error); expect(filter.filter?.(tool.name)).toBe(allow.length === 2); }
  }
  expect(runtimeLspToolFilter()("os.fs.read")).toBe(true);
});
it("honors a tool mutation Deny with smart low, then accepts a fresh human decision", async () => {
  const f = await fixture(), create = f.tools.find(t => t.name === "app.create")!; deny = true;
  await expect(create.run(args, ctx)).rejects.toThrow(); const count = requests.length;
  gate.setRiskReviewer({ enabled: () => true, review: async () => ({ risk: "low", reason: "inert" }) }); deny = false;
  await expect(create.run(args, ctx)).rejects.toThrow(); expect(requests).toHaveLength(count); expect(existsSync(join(root, "apps/ordinary/index.html"))).toBe(false);
  gate.clearSessionGrants(ctx.sessionId); gate.setRiskReviewer(undefined); expect((await create.run(args, ctx)).status).toBe("ok");
});
it("opens only admitted immutable bytes after explicit one-shot UI approval, never reusing a grant", async () => {
  const f = await fixture(); await f.writer.create(args.id, args.name, args.html, ctx); requests.length = 0;
  gate.setLevel(5); await f.open("ordinary", ctx); await f.open("ordinary", ctx);
  expect(requests).toHaveLength(2); for (const r of requests) expect(r).toMatchObject({ tool: "app.open", category: "trust_config", oneShot: true });
  expect(f.render).toHaveBeenCalledTimes(2); expect(f.close).toHaveBeenCalledTimes(2); expect(f.render.mock.calls[0]?.[0]).toMatchObject({ id: "ordinary", html: args.html });
});
it("keeps UI Deny binding with smart low and leaves normal storage intact", async () => {
  const f = await fixture(); await f.writer.create(args.id, args.name, args.html, ctx); requests.length = 0; deny = true;
  await expect(f.open("ordinary", ctx)).rejects.toThrow(); deny = false;
  gate.setRiskReviewer({ enabled: () => true, review: async () => ({ risk: "low", reason: "inert" }) });
  await expect(f.open("ordinary", ctx)).rejects.toThrow(); expect(f.render).not.toHaveBeenCalled(); expect(requests).toHaveLength(1);
  expect(readFileSync(join(root, "apps/ordinary/index.html"), "utf8")).toBe(args.html);
  gate.clearSessionGrants(ctx.sessionId); gate.setRiskReviewer(undefined); expect((await f.open("ordinary", ctx)).mimeType).toBe("image/jpeg");
});
it.each(["win32", "darwin"])("refuses unsupported %s before UI opening; ordinary Linux remains accepted", async platform => {
  const f = await fixture(); await f.writer.create(args.id, args.name, args.html, ctx); f.deps.platform = () => platform;
  await expect(f.open("ordinary", ctx)).rejects.toThrow(/Linux.*isolation/); expect(f.render).not.toHaveBeenCalled();
  f.deps.platform = () => "linux"; expect((await f.open("ordinary", ctx)).mimeType).toBe("image/jpeg");
});
it("rechecks changed content after UI consent and never renders the changed page", async () => {
  const f = await fixture(); await f.writer.create(args.id, args.name, args.html, ctx);
  beforeDecision = async () => { beforeDecision = async () => {}; await f.writer.update(args.id, args.name, "<p>Changed</p>", ctx); };
  await expect(f.open("ordinary", ctx)).rejects.toThrow(/changed/); expect(f.render).not.toHaveBeenCalled();
  expect((await f.open("ordinary", ctx)).mimeType).toBe("image/jpeg");
});
it("masks sentinel before render/approval/payload and keeps preview bytes out of app storage", async () => {
  const f = await fixture(); await f.writer.create(args.id, args.name, "<p>" + secret + "</p>", ctx); requests.length = 0; payloads.length = 0;
  const result = await f.open("ordinary", ctx); expect(JSON.stringify({ result, requests, payloads, render: f.render.mock.calls, gate })).not.toContain(secret);
  expect(f.render.mock.calls[0]?.[0]?.html).toContain("redacted"); expect(readFileSync(join(root, "apps/ordinary/index.html"), "utf8")).not.toContain(result.base64);
});
it("accepts a full ordinary page above the text-read cap without silently executing a truncated page", async () => {
  const f = await fixture(); const html = "<p>" + "ordinary ".repeat(10000) + "</p>"; await f.writer.create(args.id, args.name, html, ctx);
  await f.open("ordinary", ctx); expect(f.render.mock.calls[0]?.[0]?.html).toBe(html);
});
it("closes renderer on oversize preview or cancellation, then accepts ordinary use", async () => {
  const f = await fixture(); await f.writer.create(args.id, args.name, args.html, ctx); const oversized = Buffer.alloc(524289); oversized.set([255, 216, 255]); f.preview.mockResolvedValueOnce(oversized);
  await expect(f.open("ordinary", ctx)).rejects.toThrow(/preview/); expect(f.close).toHaveBeenCalledOnce();
  ctx.signal = AbortSignal.abort(); await expect(f.open("ordinary", ctx)).rejects.toThrow(); expect(f.render).toHaveBeenCalledTimes(1);
  ctx.signal = new AbortController().signal; expect((await f.open("ordinary", ctx)).mimeType).toBe("image/jpeg");
});

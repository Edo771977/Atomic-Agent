import { join } from "node:path";
import { expect, it } from "vitest";
import { compressToolResult } from "../../../compressor/result-compressor.js";
import { maskSecrets } from "../../../error-reporting/secret-detector.js";
import { maskResultSecrets } from "../../tool-output-secrets.js";
import { createOfficePublicationScope } from "./office-publication.js";

const path = join(process.cwd(), "report.docx");
const result = () => compressToolResult({ tool: "os.fs.docx", status: "ok", output: "done", details: { path, change: "created" } });
const binding = (signal = new AbortController().signal) => ({ sessionId: "s", tool: "os.fs.docx", stepIndex: 2, batchIndex: 1, signal });
const scope = (mayEmit = () => true, mask = (text: string) => text) => createOfficePublicationScope("s", mayEmit, mask);

it("keeps an opaque receipt across result wrappers, consumes only the matching call once and never serializes it", () => {
  const owner = scope();
  const raw = owner.forCall(binding())!.attach(result(), path, "created");
  const wrapped = { ...maskResultSecrets(raw), summary: "created /forged.docx", details: { path: "/forged.docx", change: "updated", extra: "untrusted" }, approvals: [] };
  expect(JSON.stringify(wrapped)).not.toContain("publication");
  expect(owner.frame(wrapped, 2, 0)).toEqual({});
  expect(scope().frame(wrapped, 2, 1)).toEqual({});
  expect(owner.frame(wrapped, 2, 1)).toEqual({ office_file: { path, change: "created" } });
  expect(owner.frame(wrapped, 2, 1)).toEqual({});
  expect(scope().frame(JSON.parse(JSON.stringify(raw)), 2, 1)).toEqual({});
});

it.each(["closed", "abort", "withheld", "secret", "huge", "control", "surrogate", "relative"])("omits unusable/private publication metadata (%s)", mode => {
  const controller = new AbortController(); let allowed = true;
  const owner = scope(() => allowed, text => maskSecrets(text, [{ label: "fixture", value: "private-sentinel", exact: true }]));
  const target = mode === "secret" ? join(process.cwd(), "private-sentinel.docx") : mode === "huge" ? join(process.cwd(), "a".repeat(5000))
    : mode === "control" ? path + "\n" : mode === "surrogate" ? path + "\ud800" : mode === "relative" ? "report.docx" : path;
  const call = owner.forCall(binding(controller.signal))!;
  const raw = call.attach(result(), target, "created");
  if (mode === "closed") owner.close();
  if (mode === "abort") controller.abort();
  if (mode === "withheld") allowed = false;
  expect(owner.frame(raw, 2, 1)).toEqual({});
  expect(owner.frame(call.attach(result(), target, "created"), 2, 1)).toEqual({});
});

it("never accepts another chat, MCP tool, status error, altered tool or ordinary serializable result", () => {
  const owner = scope();
  expect(owner.forCall({ ...binding(), sessionId: "other" })).toBeUndefined();
  expect(owner.forCall({ ...binding(), tool: "mcp.fake.office" })).toBeUndefined();
  expect(owner.frame(result(), 2, 1)).toEqual({});
  const error = owner.forCall(binding())!.attach({ ...result(), status: "error" }, path, "created");
  expect(owner.frame(error, 2, 1)).toEqual({});
  const raw = owner.forCall(binding())!.attach(result(), path, "created");
  expect(owner.frame({ ...raw, tool: "os.fs.xlsx" }, 2, 1)).toEqual({});
});

it("rejects an old receipt when a later invocation reuses the same step/call slot", () => {
  const owner = scope();
  const old = owner.forCall(binding())!.attach(result(), path, "created");
  const current = owner.forCall(binding())!.attach(result(), path, "updated");
  expect(owner.frame(old, 2, 1)).toEqual({});
  expect(owner.frame(current, 2, 1)).toEqual({ office_file: { path, change: "updated" } });
});

it("retires an attested result reported as failed, rather than allowing a later successful replay", () => {
  const owner = scope();
  const raw = owner.forCall(binding())!.attach(result(), path, "created");
  expect(owner.frame({ ...raw, status: "error" }, 2, 1)).toEqual({});
  expect(owner.frame(raw, 2, 1)).toEqual({});
});

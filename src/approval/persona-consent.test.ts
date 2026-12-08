import { afterEach, describe, expect, it, vi } from "vitest";
import { createPersonaConsentAuthority, type PersonaAction } from "./persona-consent.js";

const action: PersonaAction = { operation: "approval_rule_write", resource: "a".repeat(64), revision: "b".repeat(64), context: "c".repeat(64), preview: "Save masked settings" };
const make = (extra: Partial<Parameters<typeof createPersonaConsentAuthority>[0]> = {}) => createPersonaConsentAuthority({
  isOperator: () => true, isInteractive: () => true, present: async () => "confirm", ...extra,
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("non-delegable persona consent primitive (no API consumer)", () => {
  it("delegated authority always refuses, including a copied local receipt", async () => {
    const service = make();
    const receipt = await service.local.request(action);
    expect(await service.delegated.request({ ...action, bearer: "synthetic-owner-bearer", human: true })).toBeNull();
    expect(service.delegated.consume(receipt, action)).toBe(false);
    expect(service.local.consume(receipt, action)).toBe(true);
  });
  it("accepts one explicit decision from the trusted local TUI presenter", async () => {
    const present = vi.fn(async (record: Readonly<PersonaAction>) => {
      expect(Object.isFrozen(record)).toBe(true);
      expect(record).toEqual(action);
      return "confirm" as const;
    });
    const service = make({ present });
    const receipt = await service.local.request(action);
    expect(receipt).not.toBeNull(); expect(present).toHaveBeenCalledOnce();
    expect(service.local.consume(receipt, action)).toBe(true);
    expect(service.local.consume(receipt, action)).toBe(false);
  });
  it("fails closed without a TTY, before calling the presenter", async () => {
    const present = vi.fn(async () => "confirm" as const);
    expect(await make({ isInteractive: () => false, present }).local.request(action)).toBeNull();
    expect(present).not.toHaveBeenCalled();
  });
  it("fails closed on unavailable OS provenance or presenter", async () => {
    expect(await make({ isOperator: () => false }).local.request(action)).toBeNull();
    expect(await make({ isOperator: () => { throw Error("sensitive-probe-error"); } }).local.request(action)).toBeNull();
    expect(await createPersonaConsentAuthority({ isOperator: () => true, isInteractive: () => true }).local.request(action)).toBeNull();
  });
  it("rechecks operator and TTY after confirmation and before consumption", async () => {
    let operator = true; let tty = true;
    const service = make({ isOperator: () => operator, isInteractive: () => tty });
    const receipt = await service.local.request(action); tty = false;
    expect(service.local.consume(receipt, action)).toBe(false);
    tty = true;
    const next = await service.local.request(action); operator = false;
    expect(service.local.consume(next, action)).toBe(false);
    const late = make({ isOperator: () => operator, present: async () => { operator = false; return "confirm"; } });
    operator = true; expect(await late.local.request(action)).toBeNull();
  });
  it.each(["operation", "resource", "revision", "context"] as const)("cannot reuse consent for a different %s and retires the receipt on a wrong attempt", async field => {
    const service = make(); const receipt = await service.local.request(action);
    const other = { ...action, [field]: field === "operation" ? "secret_read" : "d".repeat(64) };
    expect(service.local.consume(receipt, other)).toBe(false);
    expect(service.local.consume(receipt, action)).toBe(false);
  });
  it("does not serialize or transfer authority to another instance", async () => {
    const service = make(); const receipt = await service.local.request(action);
    expect(JSON.stringify(receipt)).toBe("{}");
    expect(service.local.consume(JSON.parse(JSON.stringify(receipt)), action)).toBe(false);
    expect(make().local.consume(receipt, action)).toBe(false);
    expect(service.local.consume(receipt, action)).toBe(true);
  });
  it("expires with a monotonic relative clock and refuses backward/nonfinite time", async () => {
    let clock = 0; const service = make({ now: () => clock });
    const receipt = await service.local.request(action); clock += 30_000;
    expect(service.local.consume(receipt, action)).toBe(false);
    const next = await service.local.request(action); clock -= 1;
    expect(service.local.consume(next, action)).toBe(false);
    clock = NaN; expect(await service.local.request(action)).toBeNull();
  });
  it("revokes outstanding and pending decisions on Stop/close, including a late confirm", async () => {
    let answer!: (answer: "confirm") => void;
    const service = make({ present: () => new Promise(resolve => { answer = resolve; }) });
    const pending = service.local.request(action); service.close(); answer("confirm");
    expect(await pending).toBeNull();
    expect(await service.local.request(action)).toBeNull();
    const other = make(); const receipt = await other.local.request(action); other.close();
    expect(other.local.consume(receipt, action)).toBe(false);
  });
  it("refuses an already aborted request and invalidates a receipt on cancellation", async () => {
    const controller = new AbortController(); const service = make();
    const receipt = await service.local.request(action, controller.signal); controller.abort();
    expect(service.local.consume(receipt, action)).toBe(false);
    expect(await service.local.request(action, controller.signal)).toBeNull();
  });
  it("bounds pending requests and times out an unresponsive presenter", async () => {
    vi.useFakeTimers(); const present = vi.fn((_action: Readonly<PersonaAction>, _signal: AbortSignal) => new Promise<"confirm">(() => {}));
    const service = make({ present }); const pending = service.local.request(action);
    expect(await service.local.request(action)).toBeNull();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await pending).toBeNull(); expect(present).toHaveBeenCalledOnce();
    expect(present.mock.calls[0]?.[1]?.aborted).toBe(true);
  });
  it("ignores automatic, saved and missing decisions", async () => {
    for (const decision of [true, { approved: true, automatic: true }, { grant: "always" }, undefined]) {
      const service = make({ present: async () => decision as never });
      expect(await service.local.request(action)).toBeNull();
    }
  });
  it("keeps secrets and presenter errors out of console, stdout, stderr and receipts", async () => {
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const out = vi.spyOn(process.stdout, "write"); const err = vi.spyOn(process.stderr, "write");
    const sentinel = "synthetic-secret-never-log-this";
    const present = vi.fn(async () => { throw Error(sentinel); });
    const service = make({ present });
    expect(await service.local.request({ ...action, resource: sentinel })).toBeNull();
    expect(present).not.toHaveBeenCalled();
    expect(await service.local.request(action)).toBeNull();
    expect(logs.every(log => log.mock.calls.length === 0)).toBe(true);
    expect(out).not.toHaveBeenCalled(); expect(err).not.toHaveBeenCalled();
  });
  it("rejects extra fields and getters without evaluating a payload", async () => {
    const getter = vi.fn(() => "a".repeat(64));
    const poisoned = { ...action }; Object.defineProperty(poisoned, "resource", { get: getter });
    const service = make();
    expect(await service.local.request(poisoned)).toBeNull(); expect(getter).not.toHaveBeenCalled();
    expect(await service.local.request({ ...action, value: "synthetic-secret" })).toBeNull();
  });
});

it("refuses a receipt if the displayed preview changes", async () => {
  const service = make();
  const receipt = await service.local.request(action);
  expect(receipt).not.toBeNull();
  expect(service.local.consume(receipt, { ...action, preview: "Other settings" })).toBe(false);
});
it("denies a preview below the character cap but above the UTF-8 byte cap", async () => {
  const present = vi.fn(async () => "confirm" as const);
  const preview = "é".repeat(2049);
  expect(preview.length).toBeLessThan(4096);
  expect(Buffer.byteLength(preview, "utf8")).toBeGreaterThan(4096);
  expect(await make({ present }).local.request({ ...action, preview })).toBeNull();
  expect(present).not.toHaveBeenCalled();
});
it("fails closed and releases the pending slot when a presenter throws synchronously", async () => {
  const present = vi.fn<() => Promise<"confirm">>()
    .mockImplementationOnce(() => { throw Error("presentation failed"); })
    .mockResolvedValue("confirm");
  const service = make({ present });
  expect(await service.local.request(action)).toBeNull();
  expect(await service.local.request(action)).not.toBeNull();
});

it("never authorizes an ordinary terminal through the library default", async () => {
  const present = vi.fn(async () => "confirm" as const);
  const cli = createPersonaConsentAuthority({ present, isInteractive: () => true });
  expect(await cli.local.request(action)).toBeNull();
  expect(present).not.toHaveBeenCalled();
});

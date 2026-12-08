import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { composeTuiPersonaConsent, hasConsoleLogin } from "./persona-consent-host.js";

// Inert /proc records, not an observed Linux login or an operational launch.
const fixture = vi.hoisted(() => ({
  identity: { parent: 8, group: 10, session: 9, terminal: 1025 },
  input: "/dev/tty1", output: "/dev/tty1",
}));
vi.mock("../sandbox/usage-operator-context.js", () => ({ isVerifiedOperatorProcess: () => true }));
vi.mock("node:fs", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual,
    readFileSync: (path: string, ...args: unknown[]) => {
      if (!path.startsWith("/proc/")) return Reflect.apply(actual.readFileSync, undefined, [path, ...args]);
      const current = path === "/proc/" + process.pid + "/stat";
      const id = current ? fixture.identity : { parent: path === "/proc/8/stat" ? 2 : 1, group: 10, session: 9, terminal: 1025 };
      return "0 (fixture) S " + [id.parent, id.group, id.session, id.terminal].join(" ");
    },
    readlinkSync: (path: string) => path === "/proc/self/fd/0" ? fixture.input
      : path === "/proc/self/fd/1" ? fixture.output : path === "/proc/8/exe" ? "/bin/bash" : "/bin/login",
    statSync: () => ({ uid: 0 }),
  };
});

const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
const inputTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
const outputTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
const action = { operation: "approval_rule_write" as const, resource: "a".repeat(64),
  revision: "b".repeat(64), context: "c".repeat(64), preview: "Review inert fixture" };
beforeEach(() => {
  Object.defineProperty(process, "platform", { value: "linux", configurable: true });
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
  fixture.identity = { parent: 8, group: 10, session: 9, terminal: 1025 };
  fixture.input = fixture.output = "/dev/tty1";
});
afterEach(() => {
  Object.defineProperty(process, "platform", platform);
  for (const [stream, descriptor] of [[process.stdin, inputTTY], [process.stdout, outputTTY]] as const) {
    if (descriptor) Object.defineProperty(stream, "isTTY", descriptor);
    else Reflect.deleteProperty(stream, "isTTY");
  }
});

it("accepts and consumes a receipt on an unchanged simulated shadow console", async () => {
  const present = vi.fn(async () => "confirm" as const);
  const service = composeTuiPersonaConsent(present);
  const receipt = await service.local.request(action);
  expect(receipt).not.toBeNull();
  expect(service.local.consume(receipt, action)).toBe(true);
  expect(present).toHaveBeenCalledOnce();
});

const mutations = [
  ["parent", () => { fixture.identity.parent++; }],
  ["group", () => { fixture.identity.group++; }],
  ["session", () => { fixture.identity.session++; }],
  ["terminal", () => { fixture.identity.terminal++; }],
  ["input fd", () => { fixture.input = "/dev/tty2"; }],
  ["output fd", () => { fixture.output = "/dev/tty2"; }],
] as const;
it.each(mutations)("rechecks %s before presentation", async (_name, change) => {
  const present = vi.fn(async () => "confirm" as const);
  const service = composeTuiPersonaConsent(present);
  change();
  expect(await service.local.request(action)).toBeNull();
  expect(present).not.toHaveBeenCalled();
});
it.each(mutations)("rechecks %s after confirmation", async (_name, change) => {
  const service = composeTuiPersonaConsent(async () => { change(); return "confirm"; });
  expect(await service.local.request(action)).toBeNull();
});
it.each(mutations)("rechecks %s before consumption", async (_name, change) => {
  const service = composeTuiPersonaConsent(async () => "confirm");
  const receipt = await service.local.request(action);
  expect(receipt).not.toBeNull();
  change();
  expect(service.local.consume(receipt, action)).toBe(false);
});

it("documents current fail-closed rejection of an inert util-linux chain", () => {
  // Source-derived hypothetical IDs: login(2,sid=2,tty=0) -> shell(8,sid=8,tty1) -> TUI.
  const original = { parent: 8, group: 10, session: 8, terminal: 1025 };
  const read = (pid: number) => pid === 8
    ? { ...original, parent: 2, group: 8, image: "/bin/bash", uid: 1000 }
    : { parent: 1, group: 2, session: 2, terminal: 0, image: "/bin/login", uid: 0 };
  expect(hasConsoleLogin(original, read)).toBe(false);
});
it("refuses an inert pseudo-terminal chain even with matching ancestors", async () => {
  fixture.input = fixture.output = "/dev/pts/1";
  const present = vi.fn(async () => "confirm" as const);
  expect(await composeTuiPersonaConsent(present).local.request(action)).toBeNull();
  expect(present).not.toHaveBeenCalled();
});

import { expect, it, vi } from "vitest";
import { TurnController } from "./turn-controller.js";

it("W2.1 catches cancel after the lock promise settles but before dispatch", async () => {
  const controller = new TurnController();
  const abort = new AbortController();
  const run = vi.fn(async () => "unexpected");
  const reason = new DOMException("fixture stop", "AbortError");
  const remove = abort.signal.removeEventListener.bind(abort.signal);
  vi.spyOn(abort.signal, "removeEventListener").mockImplementation((...args) => {
    remove(...args);
    // The lock has settled and waitOrAbort has removed its listener,
    // but enqueue has not resumed from its await yet.
    abort.abort(reason);
  });
  const turn = controller.enqueue({ sessionId: "s", origin: "sidecar", signal: abort.signal, run });
  await expect(turn).rejects.toBe(reason);
  expect(run).not.toHaveBeenCalled();
  const next = vi.fn(async () => "next");
  expect(await controller.enqueue({ sessionId: "s", origin: "sidecar", run: next })).toBe("next");
  expect(next).toHaveBeenCalledOnce();
});

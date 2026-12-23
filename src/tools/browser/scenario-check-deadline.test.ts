import { afterEach, expect, it, vi } from "vitest";
import { checkScenarioState, checkScenarioText, checkScenarioValue } from "./scenario-check.js";

const late = "passo 3: verifica non completata entro il tempo previsto, chiedi all’umano";
const secret = "ExpectedSentinel482";
const read = async () => ({ text: '- checkbox "' + secret + '" [ref=e1]\n- text "PageSentinel138"', url: "about:blank" });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

for (const kind of ["value", "text", "check"] as const) {
  it.each(["early", "exact", "late", "contrary", "abort", "revoked"])("%s " + kind + " lookup", async mode => {
    const controller = new AbortController();
    const { signal } = controller;
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const verify = vi.fn(async () => {
      signal.throwIfAborted();
      if (now && mode === "revoked") throw Error("trust revoked");
    });
    function matches() {
      now = mode === "early" ? 999 : mode === "exact" ? 1000 : 1109;
      if (mode === "abort") controller.abort(Error("cancelled"));
      return mode !== "contrary";
    }
    const timeoutMs = 1000;
    const result = kind === "check"
      ? checkScenarioState({ kind, target: { role: "checkbox", name: secret }, state: "checked", timeoutMs },
        3, signal, 10, verify, read, async () => matches() ? "checked" : "unchecked")
      : kind === "text"
        ? checkScenarioText({ kind, text: secret, timeoutMs }, 3, signal, verify, read, async () => matches() ? "present" : "absent")
        : checkScenarioValue({ kind, target: { role: "textbox", name: secret }, value: secret, timeoutMs }, secret,
          3, signal, verify, read, async () => matches() ? "present" : "different");
    const contrary = kind === "check" ? "verifica fallita (atteso checked)" :
      kind === "text" ? "testo atteso non trovato" : "valore del campo diverso da quello atteso";
    const message = await result.then(() => "ok", error => error.message);
    expect(message).toBe(mode === "late" ? late : mode === "contrary" ? "passo 3: " + contrary :
      mode === "abort" ? "cancelled" : mode === "revoked" ? "trust revoked" : "ok");
    expect(verify).toHaveBeenCalledTimes(kind === "check" ? 3 : mode === "late" || mode === "contrary" ? 5 : 4);
  });
}

it("replaces a prior difference only when the late confirmation completes", async () => {
  vi.useFakeTimers();
  let calls = 0;
  const result = checkScenarioValue({ kind: "value", target: { role: "textbox", name: secret }, value: secret, timeoutMs: 1000 },
    secret, 3, new AbortController().signal, async () => {}, read, async () => {
      if (++calls === 1) return "different";
      vi.spyOn(performance, "now").mockReturnValue(1109);
      return "present";
    }).catch(error => error.message);
  await vi.advanceTimersByTimeAsync(100);
  expect(await result).toBe(late);
  expect(calls).toBe(2);
});

/** Simulated paired AX and DOM reads. No page, network or real timers. */
import { expect, it, vi } from "vitest";
import type { CDPSession } from "playwright-core";
import { checkScenarioValue } from "./scenario-check.js";
import { compareScenarioField } from "./scenario-value.js";

const different = "passo 2: valore del campo diverso da quello atteso";
const unknown = "passo 2: non verificabile, chiedi all’umano";
const missing = "passo 2: campo non trovato";
type Reading = { multiple?: boolean; type?: string; disabled?: boolean; none?: boolean; dom: string; ax?: string | number; label?: string; group?: boolean; unreadable?: boolean };
async function replay(role: "spinbutton" | "combobox" | "textbox" | "searchbox", expected: string,
  readings: (Reading | null)[], outcome: string, polls: number) {
  vi.useFakeTimers();
  try {
    let count = 0;
    const target = { role, name: "Field" };
    const session = {
      async send(method: string) {
        const sample = readings[Math.min(count, readings.length - 1)];
        if (method === "Accessibility.getFullAXTree") {
          const root = { frameId: "main", role: { value: "RootWebArea" } };
          const field = { role: { value: role }, name: { value: target.name }, backendDOMNodeId: 2,
            value: sample?.ax === undefined ? undefined : { value: sample.ax } };
          return { nodes: sample ? [root, field] : [root] };
        }
        expect(method).toBe("DOMSnapshot.captureSnapshot");
        count++;
        const strings = ["main", role === "combobox" ? "SELECT" : sample?.type === "textarea" ? "TEXTAREA" : "INPUT", "OPTION", "#text",
          sample?.dom, "label", sample?.label, "OPTGROUP", "type", role === "spinbutton" ? "number" : sample?.type ?? "text", "disabled", "", "multiple"];
        const nodes = sample ? {
          backendNodeId: [1, 2, 3, 4, 5], nodeName: [-1, 1, 7, 2, 3], nodeType: [9, 1, 1, 1, 3],
          attributes: [[], role === "combobox" ? [] : sample.multiple ? [8, 9, 12, 11] : [8, 9], [], sample.label === undefined ? sample.disabled ? [10, 11] : [] : [5, 6], []],
          parentIndex: [-1, 0, 1, sample.group ? 2 : 1, 3], nodeValue: [-1, -1, -1, -1, 4],
          optionSelected: { index: sample.none ? [] : [3] },
          textValue: sample.type === "textarea" ? { index: [1], value: [4] } : undefined, inputValue: sample.unreadable ? undefined : { index: [1], value: [4] },
        } : { backendNodeId: [1], nodeName: [-1], nodeType: [9], attributes: [[]], parentIndex: [-1] };
        return { strings, documents: [{ frameId: 0, nodes }] };
      },
    } as unknown as CDPSession;
    const inventory = { root: "main", frames: new Map([["main", { session }]]) };
    const start = performance.now();
    const result = checkScenarioValue({ kind: "value", target, value: expected, timeoutMs: 250 }, expected, 2,
      new AbortController().signal, async () => {}, async () => ({ url: "about:blank" }),
      () => compareScenarioField(inventory, target, expected, () => true))
      .then(() => "ok", error => String(error.message))
      .then(message => ({ message, elapsed: performance.now() - start }));
    await vi.advanceTimersByTimeAsync(300);
    expect(await result).toEqual({ message: outcome, elapsed: outcome === "ok" ? (polls - 1) * 100 : 250 });
    expect(count).toBe(polls);
  } finally { vi.useRealTimers(); }
}

it.each([
  ["19.99", Math.fround(19.99), "19.99", "ok"],
  ["19.99", Math.fround(19.99), "19.990", different],
  ["0.1", Math.fround(0.1), "0.1", "ok"],
  ["3.0", 3, "3.0", "ok"], ["3.0", 3, "3", different], ["03", 3, "03", "ok"],
  ["2.5e1", 25, "2.5e1", "ok"], ["16777217", 16777216, "16777217", "ok"],
  ["-.5E+1", -5, "-.5E+1", "ok"], ["19.99", 20, "19.99", unknown],
  ["", undefined, "", "ok"], ["", "", "", "ok"], ["", 0, "", unknown],
  ["+3", 3, "+3", unknown], ["3.", 3, "3.", unknown], ["0x10", 16, "0x10", unknown],
  [" 3", 3, " 3", unknown], ["3", undefined, "3", unknown],
] as const)("spinbutton spelling %#", (dom, ax, expected, outcome) =>
  replay("spinbutton", expected, [{ dom, ax }], outcome, outcome === "ok" ? 1 : 2));

it.each([
  ["\n    Italia\n  ", undefined, false, "Italia"],
  ["ignored", "Italia", false, "Italia"],
  [" \tSan\f  Marino\r\n", "", true, "San Marino"],
  ["\u00a0A\tB\u00a0", undefined, true, "\u00a0A B\u00a0"],
] as const)("single select label %#", (dom, label, group, ax) =>
  replay("combobox", ax, [{ dom, label, group, ax }], "ok", 1));

const ready = { dom: "ready", ax: "ready" };
const stale = { ...ready, ax: "old" };
const unreadable = { ...ready, unreadable: true };
it.each([
  ["appears", [null, ready], "ok"],
  ["never appears", [null], missing],
  ["AX catches up", [stale, ready], "ok"],
  ["AX stays stale", [stale], unknown],
  ["DOM becomes readable", [unreadable, ready], "ok"],
  ["last read inconsistent", [{ dom: "old", ax: "old" }, stale], unknown],
] satisfies [string, (Reading | null)[], string][])("value polling %s", (_, readings, outcome) =>
  replay("textbox", "ready", readings, outcome, 2));

it.each([
  ["group", { group: true, dom: " Italia ", ax: "Italia" }, "Italia", "ok"],
  ["no indent outside group", { dom: "Italia", ax: "    Italia" }, "Italia", unknown],
  ["unexpected indent", { group: true, dom: "Italia", ax: "    Italia" }, "Italia", unknown],
  ["label", { dom: "ignored", label: " X ", ax: "X" }, " X ", "ok"],
  ["keep label", { dom: "ignored", label: " X ", ax: "X" }, "X", different],
  ["keep internal spaces", { dom: "ignored", label: " A   B ", ax: "A   B" }, " A   B ", "ok"],
  ["stale label", { dom: "ignored", label: " X ", ax: "Y" }, " X ", unknown],
  ["blank label", { dom: "ignored", label: "   " }, "   ", unknown],
  ["disabled selected", { dom: "X", disabled: true, ax: "X" }, "X", "ok"],
  ["all disabled", { dom: "X", disabled: true, none: true }, "", unknown],
  ["no selection", { dom: "", none: true }, "", unknown],
] satisfies [string, Reading, string, string][])("measured option %s", (_, sample, expected, outcome) =>
  replay("combobox", expected, [sample], outcome, outcome === "ok" ? 1 : 2));

const address = "a@example.test";
it.each([
  ["textarea", "uno\ndue", "uno\ndue", "uno\ndue", "ok"],
  ["textarea", "uno\ndue", "uno\ndue", "uno\r\ndue", different],
  ["textarea", "a".repeat(201), "a".repeat(201), "a".repeat(200), different],
  ["email", address, " a@example.test ", address, "ok"],
  ["email", address, " a@example.test ", " a@example.test ", different],
  ["email", address, " b@example.test ", address, unknown],
  ["email", address, "\u00a0a@example.test ", address, unknown],
  ["tel", "+39 123", "+39 123", "+39 123", "ok"],
  ["tel", "123", " 123 ", "123", unknown],
  ["url", "https://example.test/", "https://example.test/", "https://example.test/", "ok"],
  ["search", "abc", "abc", "abc", "ok"],
])("measured %s %#", (type, dom, ax, expected, outcome) =>
  replay(type === "search" ? "searchbox" : "textbox", expected, [{ type, dom, ax }], outcome, outcome === "ok" ? 1 : 2));

it("does not apply the single email rule to a list", async () => {
  const item = { type: "email", multiple: true, dom: address };
  await replay("textbox", address, [{ ...item, ax: " a@example.test " }], unknown, 2);
  await replay("textbox", address, [{ ...item, ax: address }], "ok", 1);
});

/** Simulated Chromium AX and DOMSnapshot data. */
import type { CDPSession } from "playwright-core";
import { expect, it } from "vitest";
import { countStaticText } from "./scenario-static-text.js";

const expected = "Ordine salvato";
interface Sample {
  tag?: string; role?: string; outer?: string; attrs?: string[];
  style?: Record<string, string>; box?: number[]; bounds?: number[];
  noId?: boolean; generated?: boolean; layoutOnly?: boolean; rendered?: string;
}

function read(...samples: Sample[]) {
  const strings: string[] = [];
  const str = (s: string) => strings.push(s) - 1;
  const nodes = { backendNodeId: [1], nodeName: [str("#document")], nodeType: [9], parentIndex: [-1], attributes: [[] as number[]] };
  const ax: object[] = [{ nodeId: "1", frameId: "root", role: { value: "RootWebArea" } }];
  const bounds: number[][] = [], text: number[] = [], nodeIndex: number[] = [];
  const styles: Record<string, string>[] = [];
  function add(parent: number, tag: string, attrs: string[], box: number[], style: Record<string, string>, value?: string) {
    const index = nodes.nodeType.length;
    nodes.backendNodeId.push(index + 1);
    nodes.nodeName.push(str(tag));
    nodes.nodeType.push(tag === "#text" ? 3 : 1);
    nodes.parentIndex.push(parent);
    nodes.attributes.push(attrs.map(str));
    nodeIndex.push(index);
    bounds.push(box);
    text.push(value ? str(value) : -1);
    styles.push({ opacity: "1", visibility: "visible", "font-size": "16px", clip: "auto", "clip-path": "none", position: "static", ...style });
    return index;
  }
  for (const sample of samples) {
    const box = sample.box ?? [10, 10, 100, 18];
    const outer = sample.outer ? add(0, sample.outer, [], box, {}) : 0;
    const element = add(outer, sample.generated ? "::before" : sample.tag ?? "DIV", sample.attrs ?? [], box, sample.style ?? {});
    const leaf = add(element, "#text", [], sample.bounds ?? box, sample.style ?? {}, sample.rendered ?? expected);
    ax.push({ nodeId: String(element + 1), parentId: "1", backendDOMNodeId: element + 1, role: { value: sample.role ?? "generic" },
      name: { value: expected, sources: [{ type: "attribute" }] } });
    if (sample.generated) {
      const inline = { nodeId: "-1", parentId: String(leaf + 1), role: { value: "InlineTextBox" } };
      ax.push(inline, { ...inline });
    }
    if (!sample.layoutOnly) ax.push({ nodeId: String(leaf + 1), parentId: String(element + 1), backendDOMNodeId: sample.generated || sample.noId ? undefined : leaf + 1,
      role: { value: "StaticText" }, name: { value: expected, sources: [{ type: "contents" }] } });
  }
  const session = { send: async (method: string, args: { computedStyles: string[] }) => {
    if (method === "Accessibility.getFullAXTree") return { nodes: ax };
    const layout = { bounds, text, nodeIndex, styles: styles.map(row => args.computedStyles.map(key => str(row[key]!))) };
    return { strings, documents: [{ frameId: str("root"), contentWidth: 800, contentHeight: 1600, nodes, layout }] };
  } } as unknown as CDPSession;
  return countStaticText(session, "root", expected, () => true);
}

it.each<[string, Sample]>([
  ["div", {}], ["span", { tag: "SPAN" }], ["li", { tag: "LI", role: "listitem" }],
  ["link", { tag: "A", role: "link", attrs: ["href", "/"] }], ["button", { tag: "BUTTON", role: "button" }],
  ["role button", { role: "button" }], ["dialog", { tag: "DIALOG", role: "dialog" }],
  ["alertdialog", { role: "alertdialog" }], ["log", { role: "log" }], ["note", { role: "note" }],
  ["figcaption", { tag: "FIGCAPTION", role: "Figcaption" }], ["blockquote", { tag: "BLOCKQUOTE", role: "blockquote" }],
  ["nested emphasis", { outer: "STRONG", tag: "EM", role: "emphasis" }], ["body", { tag: "BODY" }],
  ["below fold", { box: [0, 1300, 100, 18] }], ["partial clip", { style: { position: "absolute", clip: "rect(0px, 30px, 10px, 0px)" } }],
  ["2px inset remainder", { style: { "clip-path": "inset(8px 49%)" } }],
  ["aria-hidden false", { attrs: ["aria-hidden", "false"] }],
])("counts %s", async (_, sample) => expect(await read(sample)).toBe(1));

it.each<[string, Sample]>([
  ["sr-only", { box: [10, 10, 1, 1], bounds: [10, 10, 100, 18], style: { position: "absolute", clip: "rect(0px, 0px, 0px, 0px)" } }],
  ["inset", { style: { "clip-path": "inset(50%)" } }], ["tiny", { bounds: [0, 0, 1, 10] }],
  ["zero font", { style: { "font-size": "0px" } }], ["left -9999px", { style: { position: "absolute" }, box: [-9999, 0, 100, 18] }],
  ["past document", { box: [0, 1600, 100, 18] }], ["aria-hidden", { outer: "DIV", attrs: ["aria-hidden", "true"] }],
  ["before", { generated: true }], ["attribute only", { attrs: ["aria-label", expected], layoutOnly: true }],
  ["option", { outer: "SELECT", tag: "OPTION", role: "option" }], ["option role", { role: "option" }],
  ["hidden attribute", { attrs: ["hidden", ""] }],
  ["visibility", { style: { visibility: "hidden" } }],
])("excludes %s even alongside a visible div", async (_, sample) => {
  expect(await read(sample)).toBe(0);
  if (!sample.role) expect(await read({ ...sample, role: "heading" })).toBe(0);
  expect(await read({}, sample)).toBe(1);
});

it("ignores an input beside a div", async () => {
  expect(await read({}, { tag: "INPUT", attrs: ["value", expected] })).toBe(1);
});
it("counts a heading and a div separately", async () => {
  expect(await read({}, { tag: "H2", role: "heading" })).toBe(2);
});
it("cannot verify divergent first-letter layout", async () => {
  expect(await read({ rendered: expected.slice(1) })).toBeUndefined();
});

it.each(["textbox", "searchbox", "combobox", "listbox", "spinbutton"])("excludes %s ancestry", async role => {
  expect(await read({ role }, {})).toBe(1);
});
it("requires review for unsupported clipping and unresolved DOM identity", async () => {
  expect(await read({ style: { "clip-path": "circle(40%)" } })).toBeUndefined();
  expect(await read({ noId: true })).toBeUndefined();
  expect(await read({ style: { "clip-path": "inset(0px)" } })).toBe(1);
});

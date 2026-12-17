/** Simulated Chromium AX and DOMSnapshot data. */
import type { CDPSession } from "playwright-core";
import { expect, it } from "vitest";
import { countStaticText } from "./scenario-static-text.js";

const expected = "Ordine salvato";
interface Sample {
  middleStyle?: Record<string, string>; outerClient?: number[];
  tag?: string; role?: string; outer?: string; outerStyle?: Record<string, string>; outerBox?: number[]; client?: number[]; attrs?: string[];
  style?: Record<string, string>; box?: number[]; bounds?: number[];
  noId?: boolean; generated?: boolean; layoutOnly?: boolean; rendered?: string;
}

function read(...samples: Sample[]) {
  const strings: string[] = [];
  const str = (s: string) => strings.push(s) - 1;
  const nodes = { backendNodeId: [1], nodeName: [str("#document")], nodeType: [9], parentIndex: [-1], attributes: [[] as number[]] };
  const ax: object[] = [{ nodeId: "1", frameId: "root", role: { value: "RootWebArea" } }];
  const bounds: number[][] = [], text: number[] = [], nodeIndex: number[] = [];
  const clientRects: number[][] = [];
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
    clientRects.push([0, 0, box[2]!, box[3]!]);
    text.push(value ? str(value) : -1);
    styles.push({ opacity: "1", visibility: "visible", "font-size": "16px", clip: "auto", "clip-path": "none", position: "static", "overflow-x": "visible", "overflow-y": "visible",
      "border-width": "0px", padding: "0px", margin: "0px", display: "block", transform: "none", filter: "none",
      perspective: "none", contain: "none", "will-change": "auto", "backdrop-filter": "none", "container-type": "normal",
      translate: "none", rotate: "none", scale: "none", "content-visibility": "visible", ...style });
    return index;
  }
  for (const sample of samples) {
    const box = sample.box ?? [10, 10, 100, 18];
    const outer = sample.outer ? add(0, sample.outer, [], sample.outerBox ?? box, sample.outerStyle ?? {}) : 0;
    if (sample.outerClient) clientRects[outer - 1] = sample.outerClient;
    const middle = sample.middleStyle ? add(outer, "DIV", [], sample.outerBox ?? box, sample.middleStyle) : outer;
    const element = add(middle, sample.generated ? "::before" : sample.tag ?? "DIV", sample.attrs ?? [], box, sample.style ?? {});
    if (sample.client) clientRects[element - 1] = sample.client;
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
    const layout = { clientRects, bounds, text, nodeIndex, styles: styles.map(row => args.computedStyles.map(key => str(row[key]!))) };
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
it("counts supported shapes and requires review for unresolved DOM identity", async () => {
  expect(await read({ style: { "clip-path": "circle(40%)" } })).toBe(1);
  expect(await read({ noId: true })).toBeUndefined();
  expect(await read({ style: { "clip-path": "inset(0px)" } })).toBe(1);
});

const hidden = { "overflow-x": "hidden", "overflow-y": "hidden" };
const scrollport = { outer: "DIV", outerStyle: { "overflow-y": "auto" }, outerBox: [0, 40, 120, 40] };
it.each<[string, Sample, number]>([
  ["sr-only without clip", { box: [10, 10, 1, 1], bounds: [10, 10, 100, 18], style: { ...hidden, position: "absolute" } }, 0],
  ["height zero", { outer: "DIV", outerBox: [10, 10, 100, 0], outerStyle: hidden }, 0],
  ["max-height zero", { box: [10, 10, 100, 0], bounds: [10, 10, 100, 18], style: hidden }, 0],
  ["horizontal overflow", { style: { "overflow-x": "hidden" }, bounds: [150, 10, 40, 18] }, 0],
  ["vertical escape allowed", { style: { "overflow-x": "clip" }, bounds: [20, 200, 40, 18] }, 1],
  ["border is not visible content", { box: [0, 0, 100, 100], client: [5, 5, 90, 90], bounds: [10, 95, 50, 20], style: hidden }, 0],
  ["auto initially visible", { ...scrollport, box: [10, 40, 100, 18] }, 1],
  ["auto scrolled into view", { ...scrollport, box: [10, 55, 100, 18] }, 1],
  ["auto below", { ...scrollport, box: [10, 90, 100, 18] }, 0],
  ["auto above", { ...scrollport, box: [10, 10, 100, 18] }, 0],
  ["scroll sliver", { ...scrollport, outerStyle: { "overflow-y": "scroll" }, box: [10, 79, 100, 18] }, 0],
  ["clip two pixels", { ...scrollport, outerStyle: { "overflow-y": "clip" }, box: [10, 78, 100, 18] }, 1],
  ["BODY propagated", { tag: "BODY", box: [0, 0, 0, 0], bounds: [20, 20, 40, 18], style: hidden }, 1],
  ["HTML propagated", { tag: "HTML", box: [0, 0, 0, 0], bounds: [20, 20, 40, 18], style: hidden }, 1],
])("overflow %s", async (_, sample, count) => expect(await read(sample)).toBe(count));

it.each<[string, number, number[]?]>([
  ["polygon(0 0, 100% 0, 100% 100%, 0 100%)", 1],
  ["polygon(evenodd, 0 0, 100% 0, 0 100%, 100% 100%)", 1],
  ["polygon(0 0, 50% 0, 50% 100%, 0 100%)", 0, [49, 10, 30, 20]],
  ["circle(at center)", 1], ["ellipse()", 1],
  ["inset(0 round 5px 15px / 10% 12%)", 1],
  ["ellipse(45% 40% at 50% 50%)", 1], ["circle(closest-side at center)", 1],
  ["ellipse(farthest-side closest-side at right center)", 1],
  ["circle(0)", 0], ["ellipse(10px 0px)", 0],
  ["polygon(10px 10px, 10px 10px, 10px 10px)", 0],
  ["polygon(0 0, 50% 50%, 100% 100%)", 0],
  ["inset(0 round 12px)", 1], ["inset(10px) border-box", 1],
  ["inset(50% round 12px)", 0], ["border-box circle(40%)", 1],
  ["inset(0 round 50%)", 0, [0, 0, 10, 10]],
  ["circle(50%)", 0, [0, 0, 10, 10]], ["ellipse(50% 50%)", 0, [90, 90, 10, 10]],
  ["polygon(0 0, 100% 0, 0 100%)", 0, [70, 70, 20, 20]],
  ["polygon(0 0, 100% 0, 100% 100%, 70% 100%, 70% 20%, 30% 20%, 30% 100%, 0 100%)", 0, [40, 50, 20, 20]],
  ["circle(40px at 50px 50px)", 1, [80, 40, 20, 20]],
])("shape %s", async (path, count, bounds) => {
  const sample = { box: [0, 0, 100, 100], bounds, style: { "clip-path": path } };
  expect(await read(sample)).toBe(count);
  expect(await read({}, sample)).toBe(1 + count);
});
it.each(["url(#x)", "path('M0 0')", "unknown(10px)"])("needs review for %s", async path => {
  expect(await read({ style: { "clip-path": path } })).toBeUndefined();
});
it("applies the shape to the final area left by outer overflow", async () => {
  expect(await read({ box: [0, 0, 100, 100], style: { "clip-path": "circle(50%)" },
    outer: "DIV", outerBox: [0, 0, 10, 10], outerStyle: hidden })).toBe(0);
});

it.each<[string, number]>([
  ["inset(0) content-box", 0], ["padding-box inset(0)", 1],
  ["circle(50% at center) content-box", 0], ["inset(0) margin-box", 1],
])("uses reference edges for %s", async (path, count) => {
  expect(await read({ box: [0, 0, 100, 100], bounds: [5, 40, 10, 20],
    style: { "clip-path": path, padding: "12px", "border-width": "5px", margin: "1px 5px" } })).toBe(count);
});

it("does not combine disjoint witnesses from nested shapes", async () => {
  expect(await read({ outer: "DIV", box: [0, 0, 100, 100],
    style: { "clip-path": "polygon(0 0, 90% 0, 0 90%)" },
    outerStyle: { "clip-path": "polygon(100% 100%, 100% 10%, 10% 100%)" } })).toBe(0);
});

it.each([[-50, 0], [-10, 1]])("requires overlap inside the document at x=%i", async (x, count) => {
  expect(await read({ box: [x, 0, 100, 100], bounds: [x, 80, 100, 20],
    style: { "clip-path": "polygon(0 0, 100% 0, 0 100%)" } })).toBe(count);
});

it("clips to a rectangular inset before testing the circle", async () => {
  expect(await read({ outer: "DIV", box: [0, 0, 100, 100],
    style: { "clip-path": "circle(50%)" }, outerStyle: { "clip-path": "inset(0 90% 90% 0)" } })).toBe(0);
});

it("keeps a common interval in nested clips", async () => {
  expect(await read({ outer: "DIV", box: [0, 0, 100, 100],
    style: { "clip-path": "circle(50%)" }, outerStyle: { "clip-path": "polygon(0 0, 100% 0, 0 100%)" } })).toBe(1);
});

it("requests review beyond the polygon work limit", async () => {
  const polygon = (n: number) => "polygon(0 0, 100% 0, 100% 100%" + ", 0 100%".repeat(n - 3) + ")";
  expect(await read({ style: { "clip-path": polygon(128) } })).toBe(1);
  expect(await read({ style: { "clip-path": polygon(129) } })).toBeUndefined();
});

const diagonal = "polygon(0px 0px, 100% 0px, 100% calc(100% - 40px), 0px 100%)";
it.each<[string, number, number[], number?]>([
  [diagonal, 1, [80, 40, 15, 15]],
  [diagonal, 0, [80, 80, 15, 15]],
  [diagonal, 0, [0, 0, 80, 18], 1],
  ["inset(calc(10px + 5%))", 1, [30, 30, 40, 18]],
  ["inset(calc(10px + 5%))", 0, [0, 0, 12, 12]],
  ["inset(max(50%, calc(10% + 1px)))", 0, [30, 30, 40, 18]],
  ["circle(clamp(0px, min(30%, 40px), 50%))", 1, [40, 40, 20, 20]],
  ["circle(min(0px, 40%))", 0, [40, 40, 20, 20]],
])("CSS math %s, expected %i at %j", async (path, count, bounds, size = 100) => {
  const sample = { style: { "clip-path": path }, box: [0, 0, size, size], bounds };
  expect(await read(sample)).toBe(count);
  expect(await read({}, sample)).toBe(1 + count);
});
it.each(["inset(calc(10% + 2px)", "circle(max(1px, 10%)))", "inset(calc(10% + url(#x)))"])(
  "requires review for malformed math %s", async path => expect(await read({ style: { "clip-path": path } })).toBeUndefined());
it.each(["polygon(0 0, calc(50% * 2) 0, 0 100%)", "inset(calc(10% * 2))", "circle(calc(20% * 2))"])(
  "uses an unresolved bound only to reject %s", async path => {
    const style = { "clip-path": path };
    expect(await read({ style })).toBeUndefined();
    expect(await read({ style, box: [0, 0, 1, 1], bounds: [0, 0, 80, 18] })).toBe(0);
  });

it.each(["inline", "contents", "", "unknown"])("overflow with display '%s' and empty client", async display => {
  expect(await read({ tag: "SPAN", style: { ...hidden, display }, client: [0, 0, 0, 0] }))
    .toBe(display === "inline" || display === "contents" ? 1 : undefined);
});

const toast = { ...scrollport, outer: "MAIN", style: { position: "fixed" } };
it("counts a fixed toast above a scrolling main", async () => expect(await read(toast)).toBe(1));
it.each<Record<string, string>>([
  { transform: "matrix(1, 0, 0, 1, 0, 0)" }, { perspective: "2px" }, { filter: "blur(1px)" },
  { contain: "layout style" }, { contain: "paint" }, { contain: "strict" }, { contain: "content" },
  { "will-change": "opacity, transform" }, { "backdrop-filter": "blur(1px)" }, { "container-type": "size" },
  { translate: "0px" }, { rotate: "0deg" }, { scale: "1" }, { "content-visibility": "auto" },
])("reapplies overflow above a fixed containing block %j", async middleStyle => {
  expect(await read({ ...toast, middleStyle })).toBe(0);
});
it("requires review for unreadable containing block styles", async () => {
  expect(await read({ ...toast, middleStyle: { transform: "" } })).toBeUndefined();
});
it("does not bypass an unknown empty client above a fixed toast", async () => {
  expect(await read({ ...toast, outerStyle: { ...hidden, display: "" }, outerClient: [0, 0, 0, 0] })).toBeUndefined();
});
it.each(["static", "relative"])("absolute under %s overflow", async position => {
  expect(await read({ ...scrollport, outerBox: [0, 40, 120, 40], outerStyle: { position: "relative" },
    middleStyle: { ...hidden, position }, style: { position: "absolute" } })).toBe(position === "static" ? 1 : 0);
});
it("keeps clip-path while bypassing overflow", async () => {
  expect(await read({ ...toast, outerStyle: { ...hidden, "clip-path": "inset(50%)" } })).toBe(0);
});
it("reapplies overflow above the absolute containing block", async () => {
  expect(await read({ ...scrollport, middleStyle: { position: "relative" }, style: { position: "absolute" } })).toBe(0);
});
it("keeps a fixed element's own overflow", async () => {
  expect(await read({ ...toast, style: { ...hidden, position: "fixed" }, bounds: [10, 90, 100, 18] })).toBe(0);
});

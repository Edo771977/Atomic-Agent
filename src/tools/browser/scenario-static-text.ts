import type { CDPSession } from "playwright-core";
import { normalizeScenarioText } from "./scenario-check.js";

const controls = new Set(["textbox", "searchbox", "combobox", "listbox", "option", "spinbutton"]);

const computedStyles = ["opacity", "visibility", "font-size", "clip", "clip-path", "position"];
type Area = { left: number; top: number; right: number; bottom: number };

function rectangle(bounds: number[] | undefined) {
  if (bounds?.length !== 4 || !bounds.every(Number.isFinite)) return;
  const [x, y, w, h] = bounds as [number, number, number, number];
  return { left: x, top: y, right: x + w, bottom: y + h };
}

// Chromium serializes legacy rect as four offsets from the top left.
// Inset uses CSS shorthand and measures each edge from its own side.
function intersect(area: Area, box: Area, css: string, inset: boolean): boolean {
  const match = (inset ? /^inset\(([^()]+)\)$/ : /^rect\(([^()]+)\)$/).exec(css);
  if (!match) return false;
  const parts = match[1]!.trim().split(/[\s,]+/);
  if (parts.length > 4 || !inset && parts.length !== 4) return false;
  const [top, right = top, bottom = top, left = right] = parts as [string, ...string[]];
  const width = box.right - box.left, height = box.bottom - box.top;
  function length(token: string, size: number, fallback: number) {
    if (!inset && token === "auto") return fallback;
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|%)$/.test(token)) return NaN;
    const value = Number.parseFloat(token);
    return token.endsWith("%") ? size * value / 100 : value;
  }
  const r = length(right, width, width), b = length(bottom, height, height);
  area.left = Math.max(area.left, box.left + length(left, width, 0));
  area.top = Math.max(area.top, box.top + length(top, height, 0));
  area.right = Math.min(area.right, inset ? box.right - r : box.left + r);
  area.bottom = Math.min(area.bottom, inset ? box.bottom - b : box.top + b);
  return Object.values(area).every(Number.isFinite);
}

/** Only StaticText supplies comparison data. The layout snapshot can veto a
 * match (including generated content and opacity zero), never supply one. */
export async function countStaticText(session: CDPSession, frameId: string, expected: string, stable: () => boolean) {
  const { nodes } = await session.send("Accessibility.getFullAXTree", { frameId });
  if (!stable() || nodes[0]?.frameId !== frameId || nodes[0].role?.value !== "RootWebArea") return;
  const byId = new Map<string, typeof nodes[number]>();
  for (const node of nodes) {
    const previous = byId.get(node.nodeId);
    if (previous) {
      // Chromium repeats InlineTextBox leaves of generated content.
      // They cannot identify a candidate or participate in its ancestry.
      if (node.role?.value !== "InlineTextBox" || previous.role?.value !== "InlineTextBox" ||
        node.parentId !== previous.parentId || node.backendDOMNodeId || previous.backendDOMNodeId) return;
    }
    byId.set(node.nodeId, node);
  }
  const candidates: { id: number; parentOnly: boolean }[] = [];
  for (const node of nodes) {
    if (node.ignored || node.role?.value !== "StaticText" || typeof node.name?.value !== "string" ||
      normalizeScenarioText(node.name.value) !== expected) continue;
    if (node.frameId && node.frameId !== frameId) return;
    if (!node.name.sources?.some(source => source.type === "contents" && !source.superseded && !source.invalid)) continue;
    let parent = node, excluded = false;
    for (let depth = 0; parent !== nodes[0]; depth++) {
      if (depth >= nodes.length) return;
      const role = parent.role?.value;
      if (controls.has(role) || parent.properties?.some(p => p.name === "editable" || p.name === "hidden")) {
        excluded = true;
        break;
      }
      const next = parent.parentId && byId.get(parent.parentId);
      if (!next || next.role?.value === "InlineTextBox") return;
      parent = next;
    }
    if (excluded) continue;
    // Generated AX text can lack its own DOM id. Its parent's id can
    // establish a pseudo-element exclusion, never a positive match.
    const id = node.backendDOMNodeId ?? (node.parentId && byId.get(node.parentId)?.backendDOMNodeId);
    if (!id) return;
    candidates.push({ id, parentOnly: !node.backendDOMNodeId });
  }
  if (!candidates.length) return 0;
  const { strings, documents } = await session.send("DOMSnapshot.captureSnapshot", { computedStyles });
  if (!stable()) return;
  const docs = documents.filter(doc => strings[doc.frameId] === frameId);
  if (docs.length !== 1) return;
  const { nodes: dom, layout, contentWidth, contentHeight } = docs[0]!;
  if (contentWidth === undefined || contentHeight === undefined || !Number.isFinite(contentWidth) || !Number.isFinite(contentHeight)) return;
  if (!dom.backendNodeId || !dom.parentIndex || !dom.nodeType || !dom.nodeName || !dom.attributes) return;
  const indices = new Map(dom.backendNodeId.map((id, i) => [id, i]));
  const rows = new Map(layout.nodeIndex.map((index, row) => [index, row]));
  let matches = 0;
  candidate: for (const { id, parentOnly } of candidates) {
    const index = indices.get(id);
    if (index === undefined) return;
    if (parentOnly) {
      if (["::before", "::after"].includes(strings[dom.nodeName[index]!]!)) continue;
      return;
    }
    if (dom.nodeType[index] !== 3) continue;
    const row = rows.get(index);
    if (row === undefined) return;
    const area = rectangle(layout.bounds[row]);
    if (!area) return;
    if (area.right <= area.left || area.bottom <= area.top) continue;
    if (normalizeScenarioText(strings[layout.text[row]!] ?? "") !== expected) return;
    for (let i = index; dom.nodeType[i] !== 9;) {
      const tag = strings[dom.nodeName[i]!];
      if (!tag) return;
      if (["INPUT", "TEXTAREA", "SELECT", "OPTION", "::before", "::after"].includes(tag)) continue candidate;
      const attrs = dom.attributes[i];
      if (!attrs) return;
      for (let a = 0; a < attrs.length; a += 2) {
        const key = strings[attrs[a]!], value = strings[attrs[a + 1]!]?.toLowerCase();
        if (key === "hidden" || key === "aria-hidden" && value === "true" ||
          key === "contenteditable" && value !== "false") continue candidate;
      }
      const line = rows.get(i);
      if (line !== undefined) {
        const styles = layout.styles[line];
        if (!styles || styles.length !== computedStyles.length) return;
        const [opacity, visibility, font, clip, path, position] = styles.map(key => strings[key]);
        if (!(Number(opacity) > 0) || visibility !== "visible") continue candidate;
        // Text rows repeat their parent's clip styles but have a different box.
        if (i === index) {
          if (!font || !Number.isFinite(Number.parseFloat(font))) return;
          if (Number.parseFloat(font) <= 0) continue candidate;
        } else {
          const box = rectangle(layout.bounds[line]);
          if (!box || !clip || !path || !position) return;
          if (clip !== "auto" && (position === "absolute" || position === "fixed") && !intersect(area, box, clip, false)) return;
          if (path !== "none" && !intersect(area, box, path, true)) return;
        }
      }
      const parent = dom.parentIndex[i];
      if (parent === undefined || parent < 0 || parent >= i) return;
      i = parent;
    }
    if (area.right - area.left < 2 || area.bottom - area.top < 2 ||
      area.right <= 0 || area.bottom <= 0 || area.left >= contentWidth || area.top >= contentHeight) continue;
    if (++matches === 2) break;
  }
  return matches;
}

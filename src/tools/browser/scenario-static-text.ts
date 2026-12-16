import type { CDPSession } from "playwright-core";
import { normalizeScenarioText } from "./scenario-check.js";

const containers = new Set(["paragraph", "heading", "cell", "gridcell", "columnheader", "rowheader", "LabelText", "status", "alert"]);
const controls = new Set(["textbox", "searchbox", "combobox", "listbox", "option", "spinbutton"]);

/** Only StaticText supplies comparison data. The layout snapshot can veto a
 * match (including generated content and opacity zero), never supply one. */
export async function countStaticText(session: CDPSession, frameId: string, expected: string, stable: () => boolean) {
  const { nodes } = await session.send("Accessibility.getFullAXTree", { frameId });
  if (!stable() || nodes[0]?.frameId !== frameId || nodes[0].role?.value !== "RootWebArea") return;
  const byId = new Map(nodes.map(node => [node.nodeId, node]));
  if (byId.size !== nodes.length) return;
  const candidates: number[] = [];
  for (const node of nodes) {
    if (node.ignored || node.role?.value !== "StaticText" || typeof node.name?.value !== "string" ||
      normalizeScenarioText(node.name.value) !== expected) continue;
    if (node.frameId && node.frameId !== frameId) return;
    if (!node.name.sources?.some(source => source.type === "contents" && !source.superseded && !source.invalid)) continue;
    let parent = node, allowed = false, excluded = false;
    for (let depth = 0; parent !== nodes[0]; depth++) {
      if (depth >= nodes.length) return;
      const role = parent.role?.value;
      if (controls.has(role) || parent.properties?.some(p => p.name === "editable" || p.name === "hidden")) {
        excluded = true;
        break;
      }
      if (!parent.ignored && containers.has(role)) allowed = true;
      const next = parent.parentId && byId.get(parent.parentId);
      if (!next) return;
      parent = next;
    }
    if (!allowed || excluded) continue;
    if (!node.backendDOMNodeId) return;
    candidates.push(node.backendDOMNodeId);
  }
  if (!candidates.length) return 0;
  const { strings, documents } = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: ["opacity", "visibility"] });
  if (!stable()) return;
  const docs = documents.filter(doc => strings[doc.frameId] === frameId);
  if (docs.length !== 1) return;
  const { nodes: dom, layout } = docs[0]!;
  if (!dom.backendNodeId || !dom.parentIndex || !dom.nodeType || !dom.nodeName || !dom.attributes) return;
  const indices = new Map(dom.backendNodeId.map((id, i) => [id, i]));
  const rows = new Map(layout.nodeIndex.map((index, row) => [index, row]));
  let matches = 0;
  candidate: for (const id of candidates) {
    const index = indices.get(id);
    if (index === undefined) return;
    if (dom.nodeType[index] !== 3) continue;
    const row = rows.get(index);
    if (row === undefined) return;
    const bounds = layout.bounds[row];
    if (!bounds || !(bounds[2]! > 0 && bounds[3]! > 0)) continue;
    if (normalizeScenarioText(strings[layout.text[row]!] ?? "") !== expected) return;
    for (let i = index; dom.nodeType[i] !== 9;) {
      const tag = strings[dom.nodeName[i]!];
      if (!tag) return;
      if (["INPUT", "TEXTAREA", "SELECT", "OPTION"].includes(tag)) continue candidate;
      const attrs = dom.attributes[i];
      if (!attrs) return;
      for (let a = 0; a < attrs.length; a += 2) {
        if (strings[attrs[a]!] === "contenteditable" && strings[attrs[a + 1]!] !== "false") continue candidate;
      }
      const line = rows.get(i);
      if (line !== undefined) {
        const styles = layout.styles[line];
        if (!styles || styles.length !== 2) return;
        if (!(Number(strings[styles[0]!]) > 0) || strings[styles[1]!] !== "visible") continue candidate;
      }
      const parent = dom.parentIndex[i];
      if (parent === undefined || parent < 0 || parent >= i) return;
      i = parent;
    }
    if (++matches === 2) break;
  }
  return matches;
}

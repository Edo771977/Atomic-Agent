import type { CDPSession } from "playwright-core";
import type { ScenarioTarget } from "./scenario-contract.js";
import type { ValueState } from "./scenario-check.js";

interface Inventory { root: string; frames: Map<string, { session: CDPSession }> }

/** Only a verdict leaves this scope. Never dereference a field value until
 * all frames have been checked and the live DOM permits comparison. */
export async function compareScenarioField({ root, frames }: Inventory, target: ScenarioTarget,
  expected: string, stable: () => boolean): Promise<ValueState | undefined> {
  const session = frames.get(root)?.session;
  if (!session || !stable()) return;
  const { nodes } = await session.send("Accessibility.getFullAXTree", { frameId: root });
  const matches = (tree: typeof nodes, id: string) => {
    if (tree[0]?.frameId !== id || tree[0].role?.value !== "RootWebArea") return;
    return tree.filter(node => !node.ignored && node.name?.value === target.name && node.role?.value === target.role);
  };
  const main = matches(nodes, root);
  if (!stable() || !main) return;
  if (main.length > 1) return "ambiguous";
  for (const [frameId, child] of frames) {
    if (frameId === root) continue;
    if (!stable()) return;
    const remote = matches((await child.session.send("Accessibility.getFullAXTree", { frameId })).nodes, frameId);
    if (!stable() || !remote) return;
    if (remote.length) return "ambiguous";
  }
  const field = main[0];
  const { strings, documents } = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: [] });
  if (!stable()) return;
  const docs = documents.filter(doc => strings[doc.frameId] === root);
  if (docs.length !== 1) return;
  const dom = docs[0]!.nodes;
  const { backendNodeId, nodeName, attributes, nodeType, parentIndex } = dom;
  if (!backendNodeId || !nodeName || !attributes || !nodeType || !parentIndex) return;
  const tag = (i: number) => strings[nodeName[i]!];
  // Read only relevant attribute pairs. In particular skip the value attribute.
  const attribute = (i: number, key: string) => {
    const attrs = attributes[i];
    if (!attrs || attrs.length % 2) throw Error();
    for (let a = 0; a < attrs.length; a += 2) {
      const name = strings[attrs[a]!];
      if (!name) throw Error();
      if (name !== key) continue;
      const value = strings[attrs[a + 1]!];
      if (value === undefined) throw Error();
      return value;
    }
    return undefined;
  };
  if (!field) {
    // Hidden inputs can be absent from AX. File pickers and multiple
    // selects expose other roles. These clues can only explain a refusal.
    const named = new Set(nodes.filter(node => !node.ignored && node.name?.value === target.name)
      .map(node => node.backendDOMNodeId).filter(Boolean));
    let pending = false;
    for (const [i, id] of backendNodeId.entries()) {
      if (tag(i) === "INPUT") {
        const type = attribute(i, "type")?.toLowerCase();
        if (type === "hidden" && attribute(i, "aria-label") === target.name ||
          type === "file" && named.has(id)) return "excluded";
        // An explicitly named native textbox may already be in the DOM
        // while missing from AX. This clue never authorizes a value read.
        if (target.role === "textbox" && (!type || type === "text") &&
          attribute(i, "aria-label") === target.name && attribute(i, "role") === undefined) pending = true;
      }
      if (target.role === "combobox" && tag(i) === "SELECT" && named.has(id) &&
        attribute(i, "multiple") !== undefined) return "excluded";
    }
    return pending ? "unreadable" : "fieldMissing";
  }
  const id = field.backendDOMNodeId;
  if (!id || field.frameId && field.frameId !== root) return;
  const index = backendNodeId.indexOf(id);
  if (index < 0 || backendNodeId.lastIndexOf(id) !== index || nodeType[index] !== 1) return;
  const element = tag(index);
  if (!element) return;
  if (element === "SELECT" ? target.role !== "combobox" || attribute(index, "multiple") !== undefined :
    target.role === "combobox" || element !== "INPUT" && element !== "TEXTAREA") return "excluded";
  const type = attribute(index, "type")?.toLowerCase();
  if (type && ["password", "hidden", "file", "checkbox", "radio"].includes(type)) return "excluded";
  const tokens = attribute(index, "autocomplete")?.toLowerCase().split(/\s+/);
  if (tokens?.some(token => token.startsWith("cc-") ||
    ["current-password", "new-password", "one-time-code"].includes(token))) return "excluded";
  for (let i = index; nodeType[i] !== 9;) {
    const editable = attribute(i, "contenteditable");
    if (editable !== undefined && editable.toLowerCase() !== "false") return "excluded";
    const parent = parentIndex[i];
    if (parent === undefined || parent < 0 || parent >= i) return;
    i = parent;
  }

  let live: string | undefined;
  let label: string | undefined;
  if (element === "SELECT") {
    const selected = dom.optionSelected?.index.filter(i => {
      const parent = parentIndex[i];
      return parent === index || parent !== undefined && tag(parent) === "OPTGROUP" && parentIndex[parent] === index;
    });
    if (selected?.length !== 1) return "unreadable";
    const option = selected[0]!;
    if (tag(option) !== "OPTION") return "unreadable";
    label = attribute(option, "label");
    live = label;
    if (!live) {
      live = "";
      for (const [i, parent] of parentIndex.entries()) {
        if (parent !== option) continue;
        const text = strings[dom.nodeValue?.[i] ?? -1];
        if (nodeType[i] !== 3 || text === undefined) return "unreadable";
        live += text;
      }
      // HTML strip and collapse ASCII whitespace (preserve e.g. NBSP).
      live = live.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
    }
  } else {
    const values = element === "INPUT" ? dom.inputValue : dom.textValue;
    const row = values?.index.indexOf(index);
    if (!values || row === undefined || row < 0 || values.index.lastIndexOf(index) !== row) return "unreadable";
    const key = values.value[row];
    if (key === undefined) return "unreadable";
    live = key === -1 ? "" : strings[key];
  }
  if (live === undefined) return "unreadable";
  const ax = field.value;
  if (target.role === "spinbutton" && live !== "") {
    // Chromium exposes a float32. Parse only the HTML number from the
    // snapshot for corroboration, never the spelling supplied by the user.
    const number = ax?.value;
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(live) ||
      typeof number !== "number" || !Number.isFinite(Math.fround(number)) ||
      Math.fround(Number(live)) !== Math.fround(number)) return "unreadable";
  } else if (!(ax === undefined && live === "") && ax?.value !== live) {
    // Chromium omits outer spaces in option labels, but can retain them
    // in the editing buffer of a single email. Only corroborate nonempty
    // readings. Keep the HTML label and sanitized DOM spelling intact.
    const reading = ax?.value;
    if (typeof reading !== "string" || !reading || !live) return "unreadable";
    const withoutOuterSpaces = (text: string) => {
      let start = 0, end = text.length;
      while (text[start] === " ") start++;
      while (end > start && text[end - 1] === " ") end--;
      return text.slice(start, end);
    };
    if (label) {
      if (withoutOuterSpaces(label) !== reading) return "unreadable";
    } else if (element !== "INPUT" || type !== "email" || attribute(index, "multiple") !== undefined ||
      withoutOuterSpaces(reading) !== live) return "unreadable";
  }
  return live.normalize("NFC") === expected.normalize("NFC") ? "present" : "different";
}

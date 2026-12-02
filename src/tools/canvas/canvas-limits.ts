/** Work/data limits, not a sandbox for HTML or JavaScript. */
export const CANVAS_LIMITS = {
  inputBytes: 1024 * 1024,
  pageBytes: 2 * 1024 * 1024,
  scriptTags: 64,
  classicScriptBytes: 256 * 1024,
  inputNodes: 20_000,
  inputDepth: 16,
} as const;

/** Bound JSON work before parsing/coercing args or constructing escaped markup. */
export function checkCanvasInputBudget(raw: Record<string, unknown>): void {
  let bytes = 0;
  let nodes = 0;
  const charge = (count: number): void => {
    bytes += count;
    if (bytes > CANVAS_LIMITS.inputBytes) throw new Error("canvas input exceeds the 1 MiB UTF-8/work budget; split the canvas");
  };
  const visit = (value: unknown, depth: number): void => {
    if (++nodes > CANVAS_LIMITS.inputNodes || depth > CANVAS_LIMITS.inputDepth) {
      throw new Error("canvas input exceeds its structure/work budget; simplify the canvas");
    }
    if (value === undefined) return;
    if (value === null) { charge(4); return; }
    if (typeof value === "string") { charge(Buffer.byteLength(value, "utf8") + 2); return; }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("canvas numbers must be finite");
      charge(String(value).length); return;
    }
    if (typeof value === "boolean") { charge(5); return; }
    if (typeof value !== "object") throw new Error("canvas arguments must be JSON data");
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== null && prototype !== Object.prototype && prototype !== Array.prototype) {
      throw new Error("canvas arguments must be plain JSON data");
    }
    charge(2);
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      charge(Buffer.byteLength(key, "utf8") + 4);
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!property || !("value" in property)) throw new Error("canvas arguments cannot contain accessors");
      visit(property.value as unknown, depth + 1);
    }
  };
  visit(raw, 0);
}

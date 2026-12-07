/** Pure JSON-data bounds for the setup format. No reads, writes or execution. */
export const MAX_SETUP_CONFIG_BYTES = 256 * 1024;
export const MAX_SETUP_DEPTH = 12;
export const MAX_SETUP_VALUES = 20_000;

export function assertBoundedSetupData(raw: unknown): void {
  let bytes = 0;
  let values = 0;
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number): void => {
    if (++values > MAX_SETUP_VALUES || depth > MAX_SETUP_DEPTH) throw new Error("Setup data exceeds structural bounds");
    if (typeof value === "string") bytes += Buffer.byteLength(value, "utf8");
    else if (value !== null && typeof value === "object") {
      if (seen.has(value)) throw new Error("Setup data must be an acyclic JSON tree");
      seen.add(value);
      if (Array.isArray(value)) {
        if (value.length > MAX_SETUP_VALUES) throw new Error("Setup array exceeds bounds");
      } else if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
        throw new Error("Setup data must contain plain objects");
      }
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string") throw new Error("Setup data cannot contain symbol keys");
        if (Array.isArray(value) && key === "length") continue;
        if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error("Setup data contains a reserved key");
        bytes += Buffer.byteLength(key, "utf8");
        if (bytes > MAX_SETUP_CONFIG_BYTES) throw new Error("Setup data exceeds byte bounds");
        const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, "value")) throw new Error("Setup data cannot contain accessors");
        visit(descriptor.value, depth + 1);
      }
      seen.delete(value);
    } else if (typeof value !== "boolean" && value !== null && (typeof value !== "number" || !Number.isFinite(value))) {
      throw new Error("Setup data must contain JSON values");
    }
    if (bytes > MAX_SETUP_CONFIG_BYTES) throw new Error("Setup data exceeds byte bounds");
  };
  visit(raw, 0);
}

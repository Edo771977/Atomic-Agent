import type { ToolDescriptor } from "../../../prompt/stable-prefix.js";
import baseline from "./pre-w16-w18-tool-descriptors.json" with { type: "json" };

/** Historical test data, never rebuilt from the live catalog at test time. */
function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

/** Complete catalog at 7e5f3d256; shared by the W16 and W18 historical contract. */
export const PRE_W16_W18_TOOL_DESCRIPTORS: readonly ToolDescriptor[] = freezeDeep(baseline.descriptors as ToolDescriptor[]);

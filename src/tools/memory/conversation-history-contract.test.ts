import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as memoryTools from "./index.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { resourceClassFor } from "../../agent/tool-resource-class.js";
import { renderCompactionContext } from "../../session/session-compaction.js";

it("exposes a read-only current-conversation history builder and descriptor", () => {
  expect(Reflect.get(memoryTools, "buildConversationHistoryTool")).toBeTypeOf("function");
  expect(DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name)).toContain("conversation.history");
});
it("classifies current-conversation history as a pure read", () => {
  expect(resourceClassFor("conversation.history")).toBe("pure_read");
});
it("points the compacted conversation tail at its exact-history reader", () => {
  expect(renderCompactionContext("Fixture summary", "")).toContain("conversation.history");
});

it("admits history in the production array grammar", () => {
  const grammar = readFileSync(new URL("../../../grammars/tool-call.gbnf", import.meta.url), "utf8");
  expect(grammar).toMatch(/tool-name ::=[^\n]*conversation-tool/);
  expect(grammar).toContain('conversation-tool ::= "\\"conversation.history\\""');
  expect(grammar).toMatch(/root ::=[^\n]*tool-call-array/);
});

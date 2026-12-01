import { Box } from "ink";
import { render } from "ink-testing-library";
import { expect, it } from "vitest";
import stringWidth from "string-width";
import type { ContextUsageView } from "./select-context-usage.js";
import { ContextPanel } from "./context-panel.js";

it("keeps Unicode tool labels well formed and token columns aligned", () => {
  const usage: ContextUsageView = { tokens: 1665, contextWindow: 32768, percent: 5,
    conversationTokens: 0, conversationCap: 5000, conversationPercent: 0, capSource: null,
    droppedTurns: 0, pairs: 0, pairsCap: 20, droppedPairs: 0, pairCosts: [],
    sections: [{ label: "tool schemas", tokens: 1665 }],
    parts: [{ parent: "tool schemas", label: "mcp safe", tokens: 1665, mcpServer: "safe",
      tools: [{ label: "abcdefghij😀tail", tokens: 333 }, { label: "é".repeat(12), tokens: 222 }, { label: "👩‍💻".repeat(7), tokens: 111 }, { label: "界".repeat(12), tokens: 444 }, { label: "ascii", tokens: 555 }] }],
    toolSearchActive: false };
  const ui = render(<Box width={100} height={40}><ContextPanel usage={usage} availableRows={40} availableColumns={100} reservedForReply={4096} detail /></Box>);
  const frame = ui.lastFrame() ?? "";
  ui.unmount();
  const rows = frame.split("\n").filter(line => /333|222|111|444|555/.test(line));
  expect(rows).toHaveLength(5);
  expect(frame).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  expect(frame).not.toContain("👩‍…");
  const columns = rows.map(row => stringWidth(row.slice(0, row.search(/333|222|111|444|555/))));
  expect(new Set(columns).size).toBe(1);
  expect(rows.find(row => row.includes("333"))).toContain("abcdefghij…");
});

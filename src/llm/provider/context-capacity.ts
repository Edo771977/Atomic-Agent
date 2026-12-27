import { estimateTokens } from "../../prompt/token-budget.js";
import { TransportError } from "../reliability/llm-failures.js";

/** Estimates only; includes framing and reserves rather than silently dropping content. */
export function assertContextCapacity(input: unknown, budget: { window: number | null; replyReserve: number }): void {
  if (budget.window === null) return;
  const text = typeof input === "string" ? input : JSON.stringify(input);
  const tokens = estimateTokens(text, "cloud");
  const required = tokens + budget.replyReserve + 1024;
  // The correction can trigger earlier packing, but cannot prove overflow.
  // When only the new estimate crosses the limit, let the provider decide.
  if (required > budget.window && estimateTokens(text, "local") + budget.replyReserve + 1024 > budget.window) throw new TransportError(
    `Full cloud context exceeds context window: ${budget.window} tokens. Estimated ${tokens} input + ${budget.replyReserve} reply reserve + 1024 safety tokens. No content was truncated.`,
    400, "context-capacity",
  );
}

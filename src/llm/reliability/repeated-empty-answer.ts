import { LlmFailure, ModelError } from "./llm-failures.js";
/** #1947: only the current native-tools failure after two empty initial answers. */
export function isRepeatedEmptyAnswer(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 6; depth++) {
    // The first canonical failure owns the report. An older empty must not
    // hide a new transport, grammar, tool or differently classified failure.
    if (current instanceof LlmFailure) {
      return current instanceof ModelError && current.reason === "empty" &&
        current.transport === "native_tools" && current.stage === "initial" &&
        current.cause !== current && current.cause instanceof ModelError &&
        current.cause.reason === "empty" && current.cause.transport === "native_tools" && current.cause.stage === "initial";
    }
    if (!(current instanceof Error)) return false;
    current = current.cause;
  }
  return false;
}

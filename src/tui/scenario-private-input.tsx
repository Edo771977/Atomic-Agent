/** This port publishes prompt metadata only. Answers never enter the event bus/reducer. */
import { useEffect, useRef, type ReactElement } from "react";
import { Box, Text, useInput } from "ink";
export function createScenarioPrivateInput() {
  type Prompt = Readonly<{ name: string; secret: boolean; id: number }>;
  let prompt: Prompt | null = null, serial = 0;
  let finish: ((value: string | null) => void) | undefined;
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    snapshot: () => prompt,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    answer: (id: number, value: string | null) => { if (prompt?.id === id) finish?.(value); },
    request: (parameter: Readonly<{ name: string; secret: boolean }>, signal: AbortSignal): Promise<string | null> => {
      if (prompt || signal.aborted) return Promise.resolve(null);
      return new Promise(resolve => {
        const abort = () => finish?.(null);
        finish = value => {
          signal.removeEventListener("abort", abort);
          finish = undefined; prompt = null; publish(); resolve(signal.aborted ? null : value);
        };
        signal.addEventListener("abort", abort, { once: true });
        prompt = Object.freeze({ ...parameter, id: ++serial }); publish();
      });
    },
  };
}
export type ScenarioPrivateInput = ReturnType<typeof createScenarioPrivateInput>;
export function ScenarioPrivatePrompt({ port }: { port: ScenarioPrivateInput }): ReactElement {
  const prompt = port.snapshot();
  const value = useRef("");
  useEffect(() => () => { value.current = ""; }, []);
  useInput((input, key) => {
    if (!prompt) return;
    if (key.escape || key.ctrl && input === "c") { value.current = ""; port.answer(prompt.id, null); return; }
    if (key.return) { const answer = value.current; value.current = ""; port.answer(prompt.id, answer); return; }
    if (key.backspace || key.delete) { value.current = [...value.current].slice(0, -1).join(""); return; }
    if (!key.ctrl && !key.meta && !key.upArrow && !key.downArrow && !key.leftArrow && !key.rightArrow && !key.tab) {
      const clean = input.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
      value.current = (value.current + clean).slice(0, 2000);
    }
  });
  return <Box flexDirection="column" borderStyle="round"><Text>Private scenario parameter: {prompt?.name}</Text><Text>Input is hidden. Enter confirms; Esc cancels. No saved defaults or history.</Text></Box>;
}

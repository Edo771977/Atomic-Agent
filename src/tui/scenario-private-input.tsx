/** This port publishes prompt metadata only. Answers never enter the event bus/reducer. */
import type { ScenarioParameterPrompt } from "../tools/browser/scenario-contract.js";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Box, Text, useInput } from "ink";
export function createScenarioPrivateInput() {
  type Prompt = ScenarioParameterPrompt & { readonly id: number; maskOutput: (text: string) => string };
  let prompt: Prompt | null = null, serial = 0;
  let finish: ((value: string | null) => void) | undefined;
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    snapshot: () => prompt,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    answer: (id: number, value: string | null) => { if (prompt?.id === id) finish?.(value); },
    request: (parameter: ScenarioParameterPrompt, signal: AbortSignal, maskOutput: (text: string) => string = text => text): Promise<string | null> => {
      if (prompt || signal.aborted) return Promise.resolve(null);
      return new Promise(resolve => {
        const abort = () => finish?.(null);
        finish = value => {
          signal.removeEventListener("abort", abort);
          finish = undefined; prompt = null; publish(); resolve(signal.aborted ? null : value);
        };
        signal.addEventListener("abort", abort, { once: true });
        prompt = Object.freeze({ ...parameter, maskOutput, id: ++serial }); publish();
      });
    },
  };
}
export type ScenarioPrivateInput = ReturnType<typeof createScenarioPrivateInput>;
function constraints(p: ScenarioParameterPrompt): string {
  switch (p.type) {
    case "integer": return "integer · " + (p.min ?? Number.MIN_SAFE_INTEGER) + " to " + (p.max ?? Number.MAX_SAFE_INTEGER);
    case "decimal": return "decimal · separator " + p.separator + " · up to 6 fractional digits";
    case "enum": return "enum · ↑/↓ to select";
    default: {
      const code = p.type === "code";
      const kind = code ? "code · ASCII " + p.charset : "text";
      return kind + " · length " + Math.max(code ? 1 : 0, p.type ? p.minLength ?? 0 : 0) +
        " to " + (p.type ? p.maxLength ?? 2000 : 2000);
    }
  }
}

export function ScenarioPrivatePrompt({ port }: { port: ScenarioPrivateInput }): ReactElement {
  const prompt = port.snapshot();
  const value = useRef("");
  const cursor = useRef(0);
  const [selected, setSelected] = useState(0);
  const [rejected, setRejected] = useState(false);
  const choices = prompt?.type === "enum" ? prompt.values : undefined;
  useEffect(() => () => { value.current = ""; }, []);
  useInput((input, key) => {
    if (!prompt) return;
    if (key.escape || key.ctrl && input === "c") { value.current = ""; port.answer(prompt.id, null); return; }
    if (choices) {
      if (key.upArrow || key.downArrow) {
        cursor.current = (cursor.current + (key.upArrow ? -1 : 1) + choices.length) % choices.length;
        setSelected(cursor.current);
      }
      if (key.return) port.answer(prompt.id, choices[cursor.current]!);
      return;
    }
    if (key.return) { const answer = value.current; value.current = ""; port.answer(prompt.id, answer); return; }
    setRejected(false);
    if (key.backspace || key.delete) { value.current = [...value.current].slice(0, -1).join(""); return; }
    if (!key.ctrl && !key.meta && !key.upArrow && !key.downArrow && !key.leftArrow && !key.rightArrow && !key.tab) {
      if (!prompt.type) {
        const clean = input.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
        value.current = (value.current + clean).slice(0, 2000);
      } else {
        if (value.current.length + input.length > 2000 || /\p{Cc}/u.test(input)) {
          setRejected(true);
          return;
        }
        value.current += input;
      }
    }
  });
  const first = Math.max(0, selected - 2);
  return <Box flexDirection="column" borderStyle="round">
    <Text>Private scenario parameter: {prompt?.name}</Text>
    {prompt && <Text>{prompt.maskOutput(constraints(prompt))}</Text>}
    {rejected && <Text>Paste rejected. Too long or contains disallowed characters. Previous input kept.</Text>}
    {prompt?.invalid && <Text>Invalid value. Check the format and try again.</Text>}
    {choices ? choices.slice(first, first + 5).map((option, i) =>
      <Text key={first + i} inverse={first + i === selected}>
        {first + i === selected ? "> " : "  "}{first + i + 1}/{choices.length} {prompt!.maskOutput(JSON.stringify(option))}
      </Text>) : <Text>Input is hidden. Spaces are preserved.</Text>}
    <Text>Enter confirms. Esc cancels. No saved defaults or history.</Text>
  </Box>;
}

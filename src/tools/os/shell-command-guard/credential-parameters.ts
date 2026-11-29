import { matchingClose } from "./command-substitution.js";

export interface CredentialCommandParameter {
  name: string;
  positional: boolean;
  assigns: boolean;
}

/** Recognize syntax only: never resolve a parameter or consult the process environment. */
export function credentialCommandParameter(word: string): CredentialCommandParameter | undefined {
  let body: string, end: number;
  if (word.startsWith("${")) {
    const close = matchingClose(word, 2, "{", "}");
    if (close < 0) return undefined;
    body = word.slice(2, close);
    end = close + 1;
  } else {
    const simple = /^\$([A-Za-z_]\w*|[0-9@*])/.exec(word);
    if (!simple) return undefined;
    body = simple[1]!;
    end = simple[0].length;
  }
  if (end !== word.length && !/^\$(?:\{IFS\}|IFS\b)/.test(word.slice(end))) return undefined;
  const root = /^([A-Za-z_]\w*|\d+|[@*])/.exec(body);
  if (!root) return undefined;
  return {
    name: root[1]!,
    positional: /^(?:\d+|[@*])$/.test(root[1]!),
    assigns: /^(?:\[[\s\S]*\])?:?=/.test(body.slice(root[0].length)),
  };
}

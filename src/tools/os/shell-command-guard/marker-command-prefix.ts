/** Strip executable builtin/command prefixes, retaining query-only command flags. */
export function builtinWords(words: readonly string[]): readonly string[] {
  if (words[0] === "{") words = words.slice(1);
  while (["builtin", "command"].includes(words[0] ?? "")) {
    const command = words[0] === "command";
    words = words.slice(1);
    while (words[0]?.startsWith("-")) {
      if (command && /^-[pVv]*[Vv][pVv]*$/.test(words[0]!)) return [];
      words = words.slice(1);
    }
  }
  return words;
}

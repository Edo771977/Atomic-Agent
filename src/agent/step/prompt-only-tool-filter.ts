// Import-free: the runtime marks a turn's filter, the step reads the mark.

const promptOnlyFilters = new WeakSet<(name: string) => boolean>();

/**
 * Mark a turn's `toolFilter` as prompt-only: it hides tools from the
 * prompt catalog and the native wire, and dispatch refuses them, but the
 * step does not narrow the grammar for it (`stepGrammarToolNames`). The
 * base grammar then goes out byte-identical, as it did before the filter
 * existed. Use it only for a filter that hides a few names on a turn that
 * had no filter at all (the board card tools on a chat turn, ATO-2497):
 * the grammar may still admit them, and a call to one gets the hidden
 * tool's refusal at dispatch.
 */
export function promptOnlyToolFilter(
  filter: (name: string) => boolean,
): (name: string) => boolean {
  promptOnlyFilters.add(filter);
  return filter;
}

export function isPromptOnlyToolFilter(filter: (name: string) => boolean): boolean {
  return promptOnlyFilters.has(filter);
}


// Runtime LSP admission changes grammar/wire/dispatch, never the session catalog.
type RuntimeLspFilter = { parent: ((name: string) => boolean) | undefined; grammarNames: readonly string[] | undefined; allowLsp: boolean };
const runtimeLspFilters = new WeakMap<(name: string) => boolean, RuntimeLspFilter>();
export function runtimeLspToolFilter(parent?: (name: string) => boolean, grammarNames?: readonly string[], allowLsp = false): (name: string) => boolean {
  const filter = (name: string) => !name.startsWith("app.") && (allowLsp || name !== "os.code.lsp") && parent?.(name) !== false;
  runtimeLspFilters.set(filter, { parent, grammarNames, allowLsp });
  return parent && isPromptOnlyToolFilter(parent) ? promptOnlyToolFilter(filter) : filter;
}
export const restrictsRuntimeLsp = (filter?: (name: string) => boolean): boolean => filter !== undefined && runtimeLspFilters.has(filter);
export const runtimeLspGrammarNames = (filter?: (name: string) => boolean): readonly string[] | undefined => filter && runtimeLspFilters.get(filter)?.grammarNames;
export const catalogToolFilter = (filter?: (name: string) => boolean): ((name: string) => boolean) | undefined =>
  filter && runtimeLspFilters.has(filter) ? runtimeLspFilters.get(filter)!.parent : filter;

export const runtimeProcessToolAdmits = (filter: ((name: string) => boolean) | undefined, name: string): boolean => !restrictsRuntimeLsp(filter) || !name.startsWith("app.") && (name !== "os.code.lsp" || runtimeLspFilters.get(filter!)!.allowLsp);

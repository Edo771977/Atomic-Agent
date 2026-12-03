/**
 * Keyboard shortcuts for the idle composer, shown after the slash commands.
 * Only global keys of the idle composer go here; panels state their own
 * keys in their footers. `keys-help.test.ts` checks the labels against
 * the constants the key handlers use.
 */
export const KEYS_HELP: readonly (readonly [key: string, what: string])[] = [
  ["esc", "clear a draft or open the menu; during a turn, press 1 to confirm abort"],
  ["ctrl+g", "menu shortcut: the next key picks an item"],
  ["tab", "accept a suggestion or move focus"],
  ["ctrl+r", "where the chat runs and on which model"],
  ["ctrl+t", "Enter steers or queues while a turn runs"],
  ["ctrl+n", "open a new terminal window here"],
  ["ctrl+p", "next cloud favorite for the next turn; alt+p goes back (Option as Meta on Mac)"],
  ["ctrl+c", "copy a selection or abort a turn; press twice to quit"],
];

export function formatKeysHelp(): string {
  const width = Math.max(...KEYS_HELP.map(([key]) => key.length));
  return [
    "keys:",
    ...KEYS_HELP.map(([key, what]) => `  ${key.padEnd(width)}  ${what}`),
  ].join("\n");
}

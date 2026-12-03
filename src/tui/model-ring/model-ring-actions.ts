import { resolveStateDir } from "../../config/index.js";
import type { TuiAction } from "../tui-action.js";
import type { TuiAppCallbacks } from "../tui-app.js";
import type { TuiState } from "../tui-state.js";
import {
  currentModelRingEntry,
  describeModelRing,
  formatModelRingEntry,
  LOCAL_RING_PROVIDER,
  MODEL_RING_MAX,
  nextModelRingEntry,
  sameModelRingEntry,
  toggleModelRingEntry,
  type ModelRingDirection,
  type ModelRingEntry,
  type ModelRingState,
} from "./model-ring.js";
import type { ModelRingCommand } from "./model-ring-command.js";
import { readModelRing, writeModelRing } from "./model-ring-store.js";

/** The list is persistent; a chosen cloud model is a one-submission pin for the current TUI chat. */
/** The agent state dir, where the ring file lives; resolved without reading config.json. */
function defaultStateDir(): string {
  return resolveStateDir();
}

/**
 * The ring this session works on (ATO-2500): the `--models` list when the
 * TUI was started with one, else the shared file, read now, because the
 * desktop may have starred a model since the last read.
 */
export function loadModelRing(state: TuiState, stateDir = defaultStateDir()): ModelRingState {
  if (state.modelRing?.sessionOnly) return state.modelRing;
  return { entries: readModelRing(stateDir), sessionOnly: false };
}

/** A `--models` ring changes for this session only; the shared file is left alone. */
function saveModelRing(ring: ModelRingState, next: readonly ModelRingEntry[], stateDir: string): boolean {
  return ring.sessionOnly || writeModelRing(stateDir, next, ring.entries);
}

const SESSION_ONLY_NOTE = "\nThis session uses the --models list: changes last until you quit and are not saved.";

/** The submit path runs this; the slash parser stays pure. */
export function runModelRingCommand(
  command: ModelRingCommand,
  state: TuiState,
  dispatch: (action: TuiAction) => void,
  stateDir = defaultStateDir(),
): void {
  const ring = loadModelRing(state, stateDir);
  const note = ring.sessionOnly ? SESSION_ONLY_NOTE : "";
  const say = (text: string): void => dispatch({ type: "system_message", text: `${text}${note}` });
  const loaded = (entries: readonly ModelRingEntry[]): void =>
    dispatch({ type: "model_ring_loaded", ring: { entries: [...entries], sessionOnly: ring.sessionOnly } });
  const current = currentModelRingEntry(state);
  if (command.kind === "list") {
    loaded(ring.entries);
    say(describeModelRing(ring.entries, current));
    return;
  }
  if (command.kind === "clear") {
    if (!saveModelRing(ring, [], stateDir)) {
      say("Could not save the favorite models.");
      return;
    }
    loaded([]);
    say("Favorite models cleared.");
    return;
  }
  const entry = command.entry ?? current;
  if (!entry) {
    say("The current model cannot be a favorite (Fusion, or your own llama.cpp server). Name one: /model favorite add <provider/model>.");
    return;
  }
  const has = ring.entries.some((e) => sameModelRingEntry(e, entry));
  if (command.kind === "add" ? has : !has) {
    say(`${formatModelRingEntry(entry)} is ${has ? "already" : "not"} a favorite.\n${describeModelRing(ring.entries, current)}`);
    return;
  }
  const next = toggleModelRingEntry(ring.entries, entry);
  if (!saveModelRing(ring, next.ring, stateDir)) {
    say("Could not save the favorite models.");
    return;
  }
  loaded(next.ring);
  const full = command.kind === "add" && ring.entries.length >= MODEL_RING_MAX ? ` (the oldest one made room; at most ${MODEL_RING_MAX})` : "";
  say(`${command.kind === "add" ? "Added" : "Removed"} ${formatModelRingEntry(entry)}${full}.\n${describeModelRing(next.ring, current)}`);
}

/**
 * ctrl+p (and, with `direction` -1, alt+p or ctrl+shift+p): the next (or
 * previous) favourite becomes the chat model for the next turn, and a
 * composer notice names it with its place in the ring.
 */
export function cycleModelRing(
  state: TuiState,
  dispatch: (action: TuiAction) => void,
  callbacks: TuiAppCallbacks,
  stateDir = defaultStateDir(),
  direction: ModelRingDirection = 1,
): void {
  const notice = (text: string): void => dispatch({ type: "composer_notice", text });
  const ring = loadModelRing(state, stateDir);
  // The bar's `fav n/m` follows a list the desktop changed since the last read.
  if (!ring.sessionOnly) dispatch({ type: "model_ring_loaded", ring });
  if (ring.entries.length === 0) {
    notice("No favorite models yet: /model favorite add puts the current one in.");
    return;
  }
  if (state.providersPanel.runMode?.effective === "fusion") {
    notice("Favorite models do not switch under Fusion: /runmode cloud or local first.");
    return;
  }
  if (state.status === "running") {
    notice("Switch models after this turn.");
    return;
  }
  const cloudEntries = ring.entries.filter(entry => entry.provider !== LOCAL_RING_PROVIDER);
  const next = nextModelRingEntry(cloudEntries, currentModelRingEntry(state), direction);
  if (!next) { notice("Choose managed local models in the Local pane."); return; }
  const refused = switchToModelRingEntry(next.entry, state, callbacks);
  const where = `${ring.entries.indexOf(next.entry) + 1}/${ring.entries.length}`;
  notice(refused ? `${formatModelRingEntry(next.entry)} (${where}): ${refused}` : `Model: ${formatModelRingEntry(next.entry)} (${where})`);
}

/** Switch to `entry`; the reason it cannot be, or null when the switch was sent. */
export function switchToModelRingEntry(
  entry: ModelRingEntry,
  state: TuiState,
  callbacks: TuiAppCallbacks,
): string | null {
  if (entry.provider === LOCAL_RING_PROVIDER) return "choose a managed local model in the Local pane";
  const provider = state.providersPanel.rows.find(row => row.id === entry.provider);
  if (!provider || provider.kind === "llama-server" || provider.kind === "subscription-cli") return "choose a configured cloud API provider";
  if (!provider.hasApiKey) return "that provider has no API key";
  const { sessionId, birthId } = state.session;
  if (!sessionId || !birthId || !callbacks.onSelectCloudFavorite) return "open an identified chat first";
  return callbacks.onSelectCloudFavorite(sessionId, birthId, entry);
}

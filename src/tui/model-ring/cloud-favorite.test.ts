import { describe, expect, it, vi } from "vitest";
import { cycleModelRing } from "./model-ring-actions.js";
import { cloudState, providerRow } from "../composer-switch/composer-switch-fixtures.js";
import type { TuiAppCallbacks } from "../tui-app.js";

describe("session favorite selection", () => {
  it("uses the birth-bound TUI callback without altering provider defaults", () => {
    const state = cloudState();
    const entry = {provider:"openai",model:"gpt-5"};
    const select = vi.fn(() => null);
    const global = vi.fn();
    const view = {...state,session:{...state.session,sessionId:"s",birthId:"born"},modelRing:{entries:[entry],sessionOnly:true},
      providersPanel:{...state.providersPanel,rows:[...state.providersPanel.rows,providerRow({id:"openai", chatModel:"gpt-5"})]}};
    cycleModelRing(view,vi.fn(),{onSelectCloudFavorite:select,onProvidersSelectChatModel:global} as unknown as TuiAppCallbacks);
    expect(global).not.toHaveBeenCalled();
    expect(select).toHaveBeenCalledWith("s","born",entry);
  });
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MODEL_RING_FILE, readModelRing } from "./model-ring-store.js";

it("rejects over-budget stored favorites before parsing them", () => {
  const root = mkdtempSync(join(tmpdir(),"bounded-ring-"));
  try {
    writeFileSync(join(root,MODEL_RING_FILE),JSON.stringify({models:["fixture/model"],padding:"x".repeat(32768)}));
    expect(readModelRing(root)).toEqual([]);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
import { writeModelRing } from "./model-ring-store.js";
it("preserves a newer list when an older editor tries to replace its snapshot", () => {
  const root = mkdtempSync(join(tmpdir(),"shared-ring-"));
  const one = [{provider:"fixture",model:"first"}];
  try {
    expect(writeModelRing(root,one)).toBe(true);
    expect(writeModelRing(root,[],[])).toBe(false);
    expect(readModelRing(root)).toEqual(one);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

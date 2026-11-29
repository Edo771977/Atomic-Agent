import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";

it.each(["checkpoint", "insertMissing"])("notifies the changed ID and version pair for %s payload writes", operation => {
  const dir=mkdtempSync(join(tmpdir(),"w142-write-notify-"));
  const store=new SessionStore({dbFile:join(dir,"sessions.sqlite")});
  try {
    const state=createEmptySessionState({id:"changed",workingDir:"/fixture"});
    if(operation==="checkpoint") {store.save(state);expect(store.beginTurn(state.id)).toBe(true);}
    const listener=vi.fn(); store.subscribeSessionSearch(listener);
    const before=store.sessionSearchVersion();
    state.updatedAt++;state.turns.push({kind:"user",text:"new searchable checkpoint",at:1});
    if(operation==="checkpoint") expect(store.checkpointTurn(state,{stepsDone:1,lastStepIndex:0,request:"fixture",options:{},resumes:0,startedAt:1,updatedAt:2})).toBe(true);
    else expect(store.insertMissing([state])).toEqual([state.id]);
    expect(listener).toHaveBeenCalledWith(state.id,before,store.sessionSearchVersion());
    expect(store.sessionSearchVersion()).not.toBe(before);
    listener.mockClear();
    if(operation==="checkpoint") {store.releaseTurn(state.id,{status:"completed"});expect(store.checkpointTurn(state,{stepsDone:1,lastStepIndex:0,request:"fixture",options:{},resumes:0,startedAt:1,updatedAt:2})).toBe(false);}
    else expect(store.insertMissing([state])).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  } finally {store.close();rmSync(dir,{recursive:true,force:true});}
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionPickerEntry } from "../tui-state.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

it.each([400, 5000])("finishes %s rows under continuous external writes while rechecking privacy", count => {
  const dir=mkdtempSync(join(tmpdir(), "w142-external-progress-")), dbFile=join(dir,"sessions.sqlite");
  const store=new SessionStore({dbFile}), other=new SessionStore({dbFile});
  const sessions=Array.from({length:count},(_,n)=>{const s=createEmptySessionState({id:`s${n}`,workingDir:"/fixture"});s.turns.push({kind:"user",text:"needle original",at:1});return s;});
  const foreign=createEmptySessionState({id:"external-channel",workingDir:"/fixture"});
  const queue:Array<()=>void>=[];
  const reads=vi.fn((id:string)=>store.listSearchableChatLines(id));
  const controller=createSessionPickerSearchIndex({index:{version:()=>store.sessionSearchVersion(),subscribe:fn=>store.subscribeSessionSearch(fn),
    updatedAt:id=>store.sessionSearchUpdatedAt(id),isSearchable:id=>store.isSessionSearchable(id),sync:(n,id)=>store.syncTranscriptIndex(n,id),match:(query,sessionId)=>store.matchTranscripts({query,sessionId})},source:reads,schedule:task=>queue.push(task)});
  const entries:SessionPickerEntry[]=sessions.map(s=>({sessionId:s.id,preview:"eligible title",updatedAt:s.updatedAt,workingDir:s.workingDir,turnCount:1,stepCount:0,pinned:false}));
  try {
    store.getDatabaseHandleForRetention().transaction(()=>{for(const s of sessions)store.save(s);store.save(foreign);})();
    controller.search(entries,"needle");
    let ticks=0, writes=0;
    while(queue.length && ticks<1500 && controller.building(entries,"needle")) {
      queue.shift()!(); ticks++;
      if(ticks%50===0){
        foreign.updatedAt++;other.save(foreign);writes++;
        if(writes===1){sessions[0]!.incognito={since:1,owner:"fixture"};other.save(sessions[0]!);}
        expect(controller.search(entries,"").some(row=>row.sessionId==="s0")).toBe(false);
        expect(controller.search(entries,"needle").some(row=>row.sessionId==="s0")).toBe(false);
      }
    }
    expect(writes).toBeGreaterThan(0);
    expect(controller.building(entries,"needle")).toBe(false);
    expect(reads.mock.calls.length).toBeLessThanOrEqual(401);
    expect(new Set(reads.mock.calls.map(call=>call[0])).size).toBe(reads.mock.calls.length);
    expect(controller.search(entries,"")).toHaveLength(count-1);
    expect(controller.search(entries,"needle").some(row=>row.sessionId==="s0")).toBe(false);
    const beforeReads=reads.mock.calls.length;
    sessions[1]!.updatedAt++; sessions[1]!.turns=[{kind:"user",text:"replacement different content",at:2}]; other.save(sessions[1]!);
    controller.search(entries,"needle");
    let remaining=0; while(queue.length && remaining++<1500) queue.shift()!();
    expect(queue).toHaveLength(0);
    expect(controller.search(entries,"needle").some(row=>row.sessionId==="s1")).toBe(false);
    expect(controller.search(entries,"replacement").some(row=>row.sessionId==="s1")).toBe(true);
    expect(reads.mock.calls.length-beforeReads).toBe(1);
  } finally {controller.dispose();other.close();store.close();rmSync(dir,{recursive:true,force:true});}
},30000);

it("keeps the list's FTS backfill budget across external revisions with a slow fake clock", () => {
  let time=0, revision=0, syncCalls=0;
  const queue:Array<()=>void>=[];
  const entries:SessionPickerEntry[]=Array.from({length:400},(_,n)=>({sessionId:`s${n}`,preview:"needle title",updatedAt:1,workingDir:"/fixture",turnCount:1,stepCount:0,pinned:false}));
  const reads=vi.fn(()=>{time+=10;return [{text:"needle body"}];});
  const controller=createSessionPickerSearchIndex({index:{version:()=>revision,isSearchable:()=>{time+=0.05;return true;},
    sync:()=>{syncCalls++;time+=10;return 1000;},match:()=>[]},source:reads,schedule:task=>queue.push(task),now:()=>time});
  controller.search(entries,"needle");
  let ticks=0;
  while(queue.length && ticks<1500 && controller.building(entries,"needle")) {
    queue.shift()!(); ticks++;
    if(ticks%50===0){revision++;controller.search(entries,"needle");}
  }
  expect(controller.building(entries,"needle")).toBe(false);
  expect(reads).toHaveBeenCalledTimes(400);
  expect(controller.search(entries,"needle")).toHaveLength(400);
  expect(syncCalls).toBeLessThan(550);
  controller.dispose();
});

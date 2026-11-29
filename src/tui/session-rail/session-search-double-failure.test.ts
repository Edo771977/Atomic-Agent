import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionPickerEntry } from "../tui-state.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

it("rebuilds global FTS after a double cleanup failure instead of refreshing only one session", () => {
  const dir=mkdtempSync(join(tmpdir(),"w142-double-fts-")),store=new SessionStore({dbFile:join(dir,"sessions.sqlite")});
  const queued:Array<()=>void>=[];
  const loaded=createEmptySessionState({id:"loaded",workingDir:"/fixture"});
  const outside=createEmptySessionState({id:"outside-list",workingDir:"/fixture"});
  loaded.turns.push({kind:"user",text:"loadedold",at:1});outside.turns.push({kind:"user",text:"outsideneedle",at:1});
  const controller=createSessionPickerSearchIndex({index:{version:()=>store.sessionSearchVersion(),subscribe:fn=>store.subscribeSessionSearch(fn),isSearchable:id=>store.isSessionSearchable(id),
    sync:(n,id)=>store.syncTranscriptIndex(n,id),match:(query,sessionId)=>store.matchTranscripts({query,sessionId})},source:id=>store.listSearchableChatLines(id),schedule:task=>queued.push(task)});
  const entries:SessionPickerEntry[]=[{sessionId:loaded.id,preview:"loaded title",updatedAt:loaded.updatedAt,workingDir:loaded.workingDir,turnCount:1,stepCount:0,pinned:false}];
  const flush=()=>{let n=0;while(queued.length&&n++<2000)queued.shift()!();expect(queued).toHaveLength(0);};
  try {
    store.save(loaded);store.save(outside);store.searchTranscripts({query:"outsideneedle"});
    controller.search(entries,"loadedold");flush();
    const db=store.getDatabaseHandleForRetention();
    db.exec("CREATE TRIGGER bad_lines BEFORE DELETE ON session_search_lines BEGIN SELECT RAISE(ABORT,'lines failure'); END; CREATE TRIGGER bad_state BEFORE DELETE ON session_search_state BEGIN SELECT RAISE(ABORT,'state failure'); END");
    loaded.updatedAt++;loaded.turns=[{kind:"user",text:"loadednew",at:2}];store.save(loaded);
    db.exec("DROP TRIGGER bad_lines; DROP TRIGGER bad_state");
    expect(controller.building(entries,"loadednew")).toBe(true);
    controller.search(entries,"loadednew");flush();
    expect(controller.search(entries,"outsideneedle").map(row=>row.sessionId)).toEqual([outside.id]);
    expect(controller.search(entries,"loadedold")).toEqual([]);
    expect(controller.search(entries,"loadednew").map(row=>row.sessionId)).toEqual([loaded.id]);
  } finally {controller.dispose();store.close();rmSync(dir,{recursive:true,force:true});}
});

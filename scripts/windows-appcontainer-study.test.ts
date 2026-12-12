import { describe, expect, it } from 'vitest';
import { assess } from './windows-appcontainer-study.mjs';
const launch = (): Record<string, unknown> => ({mode:'appcontainer',phase:'runtime',exitCode:0,launchError:0,stdout:'ok',appContainer:true,capabilities:0,remaining:0,profileCleanup:0});
const reads = () => ({...launch(),phase:'reads',stdout:JSON.stringify({ordinary:true,server:true,typescript:true,sibling:false,home:false})});
const fixture = (): {rounds:number;rows:Array<Record<string,unknown>>;aclUnchanged:boolean} => ({rounds:20,rows:Array.from({length:20},(_,i)=>[{...launch(),iteration:i+1},{...reads(),iteration:i+1},{...launch(),iteration:i+1,mode:'baseline',appContainer:false}]).flat(),aclUnchanged:true});
describe('AppContainer study assessment (simulated)',()=>{
 it('accepts twenty normal runtime and scoped read successes',()=>expect(assess(fixture())).toBe('practicable'));
 for(const field of ['appContainer','capabilities','remaining','profileCleanup','exitCode','launchError','stdout']) it(`does not accept failed or unattested ${field}`,()=>{const f=fixture();f.rows[0]![field]=field==='appContainer'?false:field==='stdout'?'':1;expect(assess(f)).toBe('not-practicable');});
 it('requires a working unconfined runtime control',()=>{const f=fixture();f.rows.find(r=>r.mode==='baseline')!.stdout='';expect(assess(f)).toBe('not-practicable');});
 it('requires all twenty attempts',()=>{const f=fixture();f.rows.pop();expect(assess(f)).toBe('not-practicable');});
 it('does not count missing output as blocked sentinel reads',()=>{const f=fixture();f.rows[1]!.stdout='';expect(assess(f)).toBe('not-practicable');});
 it('refuses ordinary or package failures and sentinel leakage',()=>{for(const key of ['ordinary','server','typescript','sibling','home']){const f=fixture();const r=JSON.parse(f.rows[1]!.stdout as string);r[key]=!r[key];f.rows[1]!.stdout=JSON.stringify(r);expect(assess(f)).toBe('not-practicable');}});
 it('requires original descriptors after cleanup',()=>{const f=fixture();f.aclUnchanged=false;expect(assess(f)).toBe('not-practicable');});
});

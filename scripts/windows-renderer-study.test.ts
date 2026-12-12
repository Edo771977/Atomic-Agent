import {describe,it,expect} from 'vitest';
import {assessRenderer} from './windows-renderer-study.mjs';
const fixture=(): Array<Record<string,unknown>> =>Array.from({length:20},(_,i)=>[{iteration:i+1,mode:'baseline',jpeg:true,tcp:1,http:1,complete:true,remaining:0,cleanup:0},{iteration:i+1,mode:'appcontainer',jpeg:true,tcp:0,http:0,complete:true,remaining:0,cleanup:0,appContainer:true,capabilities:0}]).flat();
describe('Windows renderer assessment (simulated)',()=>{
 it('accepts twenty normal JPEG controls and confined renders',()=>expect(assessRenderer(fixture())).toBe(true));
 for(const field of ['jpeg','complete','appContainer','capabilities','remaining','cleanup','tcp','http'])it(`requires ${field}`,()=>{const r=fixture();r[1]![field]=typeof r[1]![field]==='boolean'?false:1;expect(assessRenderer(r)).toBe(false);});
 it('rejects a failed spy positive control',()=>{for(const key of ['tcp','http']){const r=fixture();r[0]![key]=0;expect(assessRenderer(r)).toBe(false);}});
 it('rejects missing rounds',()=>expect(assessRenderer(fixture().slice(1))).toBe(false));
});

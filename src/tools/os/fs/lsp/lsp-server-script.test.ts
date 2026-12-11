import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveLspServerScript } from "./lsp-server-script.js";
let base: string, root: string, home: string, node: string, shim: string;
beforeEach(() => { base=mkdtempSync(join(tmpdir(),"lsp script fixture "));root=join(base,"nested project");home=join(base,"manager home");node=join(base,"node prefix","bin","node");shim=join(base,"server shim");mkdirSync(root,{recursive:true});mkdirSync(join(base,"node prefix","bin"),{recursive:true});writeFileSync(node,"inert Node location, never executed");writeFileSync(shim,"#!/usr/bin/env bash\nexit 97\n"); });
afterEach(()=>{vi.unstubAllEnvs();rmSync(base,{recursive:true,force:true});});
function pkg(path:string) {mkdirSync(join(path,"lib"),{recursive:true});writeFileSync(join(path,"package.json"),JSON.stringify({name:"typescript-language-server",bin:{"typescript-language-server":"lib/cli.mjs"}}));const script=join(path,"lib","cli.mjs");writeFileSync(script,"#!/usr/bin/env node\n// inert metadata fixture, never executed\n");return realpathSync.native(script);}
it.each(["workspace","prefix","volta","asdf"])("resolves the %s installed package without executing its shim",kind=>{
 const name="typescript-language-server", paths={workspace:join(root,"node_modules",name),prefix:join(base,"node prefix","lib","node_modules",name),volta:join(home,".volta","tools","image","packages",name,"1.0.0","node_modules",name),asdf:join(home,".asdf","installs","nodejs","25.9.0","lib","node_modules",name)};
 const expected=pkg(paths[kind as keyof typeof paths]);expect(resolveLspServerScript(shim,root,{node,home})).toBe(expected);
 if(kind === "volta") { rmSync(paths.volta,{recursive:true}); const alternate=pkg(join(home,".volta","tools","image","packages",name,"1.0.0","lib","node_modules",name));expect(resolveLspServerScript(shim,root,{node,home})).toBe(alternate); }
});
it("keeps workspace resolution ahead of global and manager packages",()=>{
 const expected=pkg(join(root,"node_modules","typescript-language-server"));pkg(join(base,"node prefix","lib","node_modules","typescript-language-server"));expect(resolveLspServerScript(shim,root,{node,home})).toBe(expected);
});
it("honors the explicit real script option and refuses an unresolved shim clearly",()=>{
 expect(()=>resolveLspServerScript(shim,root,{node,home})).toThrow("ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT");
 const expected=pkg(join(base,"explicit package with spaces"));writeFileSync(expected,"export {}; // inert Node script without a shebang\n");vi.stubEnv("ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT",expected);expect(resolveLspServerScript(shim,root,{node,home})).toBe(expected);
});

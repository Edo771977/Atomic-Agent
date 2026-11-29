import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFakeKeyring } from "./fake-keyring-test-helpers.js";
import { KEYCHAIN_SERVICE, SecretKeychain } from "./secret-store.js";
import { loadDotenvFromStateDir } from "./load-dotenv.js";
import { knownSecretsFromEnv } from "../error-reporting/secret-detector.js";
import { clearProcessSecretsForTests, registerProcessSecret } from "../error-reporting/process-secrets.js";
import { containsSecret } from "../memory/memory-secret-guard.js";
const name="ATOMIC_AGENT_API_KEY",value="FourthLegacyKeychain_81mNqOpaque";
let dir:string;
const original=process.env[name];
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),"w52-legacy-mask-"));clearProcessSecretsForTests();delete process.env[name];writeFileSync(join(dir,"secrets-store.json"),JSON.stringify({store:"keychain",keychainKeys:[name]}));});
afterEach(()=>{vi.restoreAllMocks();clearProcessSecretsForTests();if(original===undefined)delete process.env[name];else process.env[name]=original;rmSync(dir,{recursive:true,force:true});});
function fakeChain(){const fake=createFakeKeyring();fake.store.set(`${KEYCHAIN_SERVICE}/${name}`,value);return {fake,kc:new SecretKeychain(()=>fake.module)};}
it("warns once per process across repeated reloads and keychain instances without printing a value",()=>{
 const warnings:string[]=[];vi.spyOn(process.stderr,"write").mockImplementation(chunk=>{warnings.push(String(chunk));return true;});
 const {kc}=fakeChain();loadDotenvFromStateDir(dir,{keychain:kc});loadDotenvFromStateDir(dir,{keychain:kc});loadDotenvFromStateDir(dir,{keychain:fakeChain().kc});
 expect(warnings.filter(text=>text.includes(name))).toHaveLength(1);expect(warnings.join(" ")).not.toContain(value);
});
it("uses a legacy keychain value only for masking outside serve and skips reading it while serve is active",()=>{
 const {fake,kc}=fakeChain();loadDotenvFromStateDir(dir,{keychain:kc});
 expect(process.env[name]).toBeUndefined();expect(knownSecretsFromEnv().some(secret=>secret.value===value)).toBe(true);
 expect(containsSecret(`Remember reference ${value}`)).toBe(true);
 const reads=fake.calls,release=registerProcessSecret("serve-api-key","ActiveServeOwner_728kLmOpaque");
 try{loadDotenvFromStateDir(dir,{keychain:kc});expect(fake.calls).toBe(reads);expect(process.env[name]).toBeUndefined();}finally{release();}
});

it("retains the last masking snapshot and does not repeat the owner warning when the keychain becomes unavailable",()=>{
 const warnings:string[]=[];vi.spyOn(process.stderr,"write").mockImplementation(chunk=>{warnings.push(String(chunk));return true;});
 const {fake,kc}=fakeChain();loadDotenvFromStateDir(dir,{keychain:kc});fake.failWith=new Error("fixture keychain denied");
 loadDotenvFromStateDir(dir,{keychain:kc});loadDotenvFromStateDir(dir,{keychain:kc});
 expect(containsSecret(`Remember reference ${value}`)).toBe(true);expect(process.env[name]).toBeUndefined();
 expect(warnings.filter(text=>text.includes(name)).length).toBeLessThanOrEqual(1);expect(warnings.join(" ")).not.toContain(value);
});

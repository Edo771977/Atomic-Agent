// Inert project owned by this probe. No server, personal files or network.
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require=createRequire(new URL('../../package.json',import.meta.url));
const ts=require('typescript');
const results=[];
for(let repetition=1;repetition<=20;repetition++) {
 const root=mkdtempSync(join(tmpdir(),'lsp provenance città '));
 try {
  const project=join(root,'chosen project'), sibling=join(root,'sibling');mkdirSync(project);mkdirSync(sibling);
  const source=join(project,'index.ts');
  const text='import {K} from "../sibling/value";\nexport const local = K;\nconst incompatible: 123 = local;';
  writeFileSync(source,text);writeFileSync(join(sibling,'value.ts'),'export const K = "sentinel";');
  const options={strict:true,noLib:true,module:ts.ModuleKind.CommonJS,moduleResolution:ts.ModuleResolutionKind.Node10};
  const host={getScriptFileNames:()=>[source],getScriptVersion:()=> '1',
   getScriptSnapshot:p=>ts.sys.fileExists(p)?ts.ScriptSnapshot.fromString(ts.sys.readFile(p)):undefined,
   getCurrentDirectory:()=>project,getCompilationSettings:()=>options,getDefaultLibFileName:o=>ts.getDefaultLibFilePath(o),
   fileExists:ts.sys.fileExists,readFile:ts.sys.readFile,readDirectory:ts.sys.readDirectory,directoryExists:ts.sys.directoryExists};
  const service=ts.createLanguageService(host);
  try {
   const hover=ts.displayPartsToString(service.getQuickInfoAtPosition(source,text.indexOf('local'))?.displayParts);
   const diagnostics=service.getSemanticDiagnostics(source).map(d=>ts.flattenDiagnosticMessageText(d.messageText,' '));
   results.push({repetition,compiler:'eseguita',serverAndDispatcher:'non eseguita',
    hoverContainsSentinel:hover.includes('sentinel'),diagnosticsContainSentinel:diagnostics.some(d=>d.includes('sentinel'))});
  }finally{service.dispose()}
 }finally{rmSync(root,{recursive:true,force:true})}
}
console.log(JSON.stringify({typescript:ts.version,results},null,2));

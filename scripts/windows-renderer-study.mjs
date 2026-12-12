export function assessRenderer(rows) {
 for(let iteration=1;iteration<=20;iteration++)for(const mode of ['baseline','appcontainer']){
  const matches=rows.filter(r=>r.iteration===iteration&&r.mode===mode);if(matches.length!==1)return false;const r=matches[0];
  if(r.jpeg!==true||r.complete!==true||r.remaining!==0||r.cleanup!==0)return false;
  if(mode==='baseline'){if(!(r.tcp>0&&r.http>0))return false;}
  else if(r.appContainer!==true||r.capabilities!==0||r.tcp!==0||r.http!==0)return false;
 }
 return true;
}

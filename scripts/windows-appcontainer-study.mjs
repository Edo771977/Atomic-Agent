// Pure assessment only. Native invocation is opt-in in the PowerShell study.
export function assess(evidence) {
  const valid = row => row.exitCode === 0 && row.launchError === 0 && row.appContainer === true && row.capabilities === 0 && row.remaining === 0 && row.profileCleanup === 0;
  if (evidence.rounds !== 20 || evidence.aclUnchanged !== true) return 'not-practicable';
  for (let iteration = 1; iteration <= 20; iteration++) {
    const controls=evidence.rows.filter(r=>r.iteration===iteration&&r.phase==='runtime'&&r.mode==='baseline');
    if(controls.length!==1||controls[0].appContainer!==false||controls[0].exitCode!==0||controls[0].launchError!==0||controls[0].stdout!=='ok'||controls[0].remaining!==0)return 'not-practicable';
    for (const phase of ['runtime', 'reads']) {
      const rows = evidence.rows.filter(r => r.iteration === iteration && r.phase === phase && r.mode === 'appcontainer');
      if (rows.length !== 1 || !valid(rows[0])) return 'not-practicable';
      if (phase === 'runtime') { if (rows[0].stdout !== 'ok') return 'not-practicable'; }
      else {
        let reads; try { reads = JSON.parse(rows[0].stdout); } catch { return 'not-practicable'; }
        if (!['ordinary', 'server', 'typescript'].every(k => reads[k] === true) || !['sibling', 'home'].every(k => reads[k] === false)) return 'not-practicable';
      }
    }
  }
  return 'practicable';
}

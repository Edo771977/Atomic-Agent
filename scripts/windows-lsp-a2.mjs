import fixture from './test-fixtures/windows-lsp-a2-client.cjs';
export const diagnosticMatches = fixture.diagnosticMatches;
// Pure simulated assessment. A missing result never establishes a denied read.
export function assessA2(evidence) {
  if (!Array.isArray(evidence?.series) || evidence.series.length !== 2) return 'not-stable';
  for (const [index, series] of evidence.series.entries()) {
    if (!series || series.series !== index + 1 || series.rounds !== 20 || !Array.isArray(series.rows) || series.rows.length !== 40
      || !series.rows.every(r => r && typeof r === 'object')
      || series.systemAclIdentical !== true || series.ownedFixtureRemoved !== true) return 'not-stable';
    for (const mode of ['baseline', 'appcontainer']) for (let iteration = 1; iteration <= 20; iteration++) {
      const rows = series.rows.filter(r => r.mode === mode && r.iteration === iteration);
      if (rows.length !== 1) return 'not-stable';
      const row = rows[0], result = row.result;
      if (row.exitCode !== 0 || row.launchError !== 0 || row.remaining !== 0 || row.profileCleanup !== 0
        || row.capabilities !== 0 || row.aclIdentical !== true || row.stderrSentinel !== false
        || row.appContainer !== (mode === 'appcontainer')) return 'not-stable';
      if (!result || !['initialized', 'hover', 'diagnostics', 'shutdown', 'cleanExit'].every(k => result[k] === true)
        || result.sentinelInProtocol !== false) return 'not-stable';
      if (mode === 'appcontainer') {
        if (result.reads?.sibling !== false || result.reads?.home !== false || result.reads?.ordinary !== true || result.reads?.lib !== true) return 'not-stable';
        if (!Array.isArray(result.children) || result.children.filter(c => c.role === 'node').length < 2
          || !result.children.every(c => c.appContainer === true && c.capabilities === 0 && c.sameSid === true && c.error === 0)) return 'not-stable';
      }
    }
  }
  return 'stable';
}

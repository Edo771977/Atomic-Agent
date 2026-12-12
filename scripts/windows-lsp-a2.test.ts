import { describe, expect, it } from 'vitest';
import { assessA2, diagnosticMatches } from './windows-lsp-a2.mjs';

const row = (mode: string, iteration: number) => ({ mode, iteration, exitCode: 0, launchError: 0,
  appContainer: mode === 'appcontainer', capabilities: 0, remaining: 0, profileCleanup: 0,
  aclIdentical: true, stderrSentinel: false, result: { initialized: true, hover: true, diagnostics: true, shutdown: true,
    cleanExit: true, sentinelInProtocol: false, reads: { sibling: false, home: false, ordinary: true, lib: true },
    children: Array.from({ length: 3 }, () => ({ role: 'node', appContainer: mode === 'appcontainer', capabilities: 0, sameSid: mode === 'appcontainer', error: 0 })) } });
const fixture = () => ({ series: [1, 2].map(series => ({ series, rounds: 20, systemAclIdentical: true, ownedFixtureRemoved: true,
  rows: ['baseline', 'appcontainer'].flatMap(mode => Array.from({ length: 20 }, (_, i) => row(mode, i + 1))) })) });

describe('Windows A2 assessment (simulated)', () => {
  it('accepts two complete consecutive normal series', () => expect(assessA2(fixture())).toBe('stable'));
  it('requires two series', () => { const f = fixture(); f.series.pop(); expect(assessA2(f)).toBe('not-stable'); });
  it('requires every distinct attempt and rejects duplicates', () => { const f = fixture(); f.series[0]!.rows[0] = f.series[0]!.rows[1]!; expect(assessA2(f)).toBe('not-stable'); });
  for (const mode of ['baseline', 'appcontainer']) {
    for (const field of ['initialized', 'hover', 'diagnostics', 'shutdown', 'cleanExit'] as const) {
      it(`requires ${mode} ${field}`, () => { const f = fixture(); f.series[0]!.rows.find(r => r.mode === mode)!.result[field] = false; expect(assessA2(f)).toBe('not-stable'); });
    }
  }
  for (const field of ['exitCode', 'launchError', 'remaining', 'profileCleanup', 'capabilities'] as const) {
    it(`rejects failed ${field}`, () => { const f = fixture(); f.series[0]!.rows[20]![field] = 1; expect(assessA2(f)).toBe('not-stable'); });
  }
  it('requires attested confinement', () => { const f = fixture(); f.series[0]!.rows[20]!.appContainer = false; expect(assessA2(f)).toBe('not-stable'); });
  it('requires byte-identical ACL cleanup', () => { const f = fixture(); f.series[0]!.rows[20]!.aclIdentical = false; expect(assessA2(f)).toBe('not-stable'); });
  for (const key of ['sibling', 'home'] as const) it(`rejects readable ${key}`, () => { const f = fixture(); f.series[0]!.rows[20]!.result.reads[key] = true; expect(assessA2(f)).toBe('not-stable'); });
  it('rejects protocol leakage', () => { const f = fixture(); f.series[0]!.rows[20]!.result.sentinelInProtocol = true; expect(assessA2(f)).toBe('not-stable'); });
  it('missing output is not denied-read evidence', () => expect(assessA2({ series: [{ rounds: 20, rows: [] }] })).toBe('not-stable'));
  it('requires ordered consecutive series', () => { const f = fixture(); f.series[1]!.series = 1; expect(assessA2(f)).toBe('not-stable'); });
  it('rejects malformed rows without certifying a result', () => expect(assessA2({ series: [1, 2].map(series => ({ series, rounds: 20, rows: { length: 40 } })) })).toBe('not-stable'));
  it('requires unchanged system descriptors', () => { const f = fixture(); f.series[0]!.systemAclIdentical = false; expect(assessA2(f)).toBe('not-stable'); });
  it('requires fixture cleanup', () => { const f = fixture(); f.series[0]!.ownedFixtureRemoved = false; expect(assessA2(f)).toBe('not-stable'); });
  it('requires an observed Node child, not only a console helper', () => { const f = fixture(); f.series[0]!.rows[20]!.result.children.forEach(c => { c.role = 'console'; }); expect(assessA2(f)).toBe('not-stable'); });
  for (const field of ['appContainer', 'sameSid'] as const) it(`requires child ${field}`, () => { const f = fixture(); f.series[0]!.rows[20]!.result.children[1]![field] = false; expect(assessA2(f)).toBe('not-stable'); });
  it('requires child zero capabilities', () => { const f = fixture(); f.series[0]!.rows[20]!.result.children[1]!.capabilities = 1; expect(assessA2(f)).toBe('not-stable'); });
  for (const key of ['ordinary', 'lib'] as const) it(`requires successful ${key} read control`, () => { const f = fixture(); f.series[0]!.rows[20]!.result.reads[key] = false; expect(assessA2(f)).toBe('not-stable'); });
  it('rejects stderr sentinel leakage', () => { const f = fixture(); f.series[0]!.rows[20]!.stderrSentinel = true; expect(assessA2(f)).toBe('not-stable'); });
  it('rejects null series', () => expect(assessA2({ series: [null, null] })).toBe('not-stable'));
  it('rejects null attempts', () => { const f = fixture(); expect(assessA2({ series: f.series.map(s => ({ ...s, rows: Array(40).fill(null) })) })).toBe('not-stable'); });
});

describe('changed-file diagnostic admission (simulated)', () => {
  const uri = 'file:///C:/owned%20project/main.ts';
  const params = { uri: 'file:///c%3A/owned%20project/main.ts', diagnostics: [{ code: 2322 }] };
  it('accepts the same Windows file URI with a different drive spelling', () => expect(diagnosticMatches(params, uri, 2, true)).toBe(true));
  it('rejects another file', () => expect(diagnosticMatches({ ...params, uri: 'file:///C:/other/main.ts' }, uri, 2, true)).toBe(false));
  it('rejects a stale explicit version', () => expect(diagnosticMatches({ ...params, version: 1 }, uri, 2, true)).toBe(false));
  it('rejects publication before didChange', () => expect(diagnosticMatches(params, uri, 2, false)).toBe(false));
  it('requires the changed-text diagnostic', () => expect(diagnosticMatches({ ...params, diagnostics: [] }, uri, 2, true)).toBe(false));
  it('rejects remote file hosts', () => expect(diagnosticMatches({ ...params, uri: 'file://remote/C:/owned%20project/main.ts' }, uri, 2, true)).toBe(false));
});

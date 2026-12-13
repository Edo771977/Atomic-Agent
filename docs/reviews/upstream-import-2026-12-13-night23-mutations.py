import json, os, pathlib, subprocess, time, sys
repo = pathlib.Path(sys.argv[1]).resolve()
out = pathlib.Path(sys.argv[2]).resolve(); out.mkdir(parents=True, exist_ok=True)
tests = ['src/runtime/scenario-consumer.test.ts', 'src/runtime/scenario-replay-consumer.test.ts', 'src/runtime/scenario-turn.test.ts', 'src/config/browser-scenarios-config.test.ts', 'src/tui/scenario-command.test.ts', 'src/tui/scenario-lifecycle.test.ts']
cases = [
 ('consumer-default', 'src/runtime/scenario-consumer.ts', 'if (!deps.enabled()) return', 'if (false) return'),
 ('project-scope', 'src/runtime/scenario-consumer.ts', 'if (!inside(project, target)) throw refusal();', 'if (false) throw refusal();'),
 ('protected-input', 'src/runtime/scenario-consumer.ts', 'for (const input of [...deps.protectedInputs(), ...(deps.approval.trustConfigPaths ?? [])])', 'for (const input of [] as string[])'),
 ('file-revision', 'src/runtime/scenario-consumer.ts', '|| !same(before, await stat(target))', '|| false'),
 ('screen-refusal', 'src/runtime/scenario-consumer.ts', 'if (scenario.steps.some(step => step.kind === "screen"))', 'if (false)'),
 ('memory-posture', 'src/runtime/scenario-consumer.ts', 'if (ctx.incognito || deps.memoryEnabled(ctx) !== true)', 'if (false)'),
 ('fresh-import-trust', 'src/runtime/scenario-consumer.ts', 'await store!.forgetTrust(saved.name, ctx);', '/* omitted */'),
 ('step-denial', 'src/tools/browser/scenario-replay.ts', 'if (result.status !== "ok") throw refusal();', 'if (false) throw refusal();'),
 ('agent-ownership', 'src/tools/browser/scenario-replay.ts', 'if (hasBrowser && (!deps.backend.scenarioReplayAllowed() || deps.policy.userProfile))', 'if (false)'),
 ('host-secret-mask', 'src/tools/browser/scenario-replay.ts', '...(deps.knownSecrets?.() ?? [])', '...[]'),
 ('step-ceiling', 'src/tools/browser/scenario-replay.ts', 'steps: 200, totalMs:', 'steps: 201, totalMs:'),
 ('private-stale-answer', 'src/tui/scenario-private-input.tsx', 'if (prompt?.id === id) finish?.(value);', 'if (prompt) finish?.(value);'),
 ('presentation-ceiling', 'src/runtime/scenario-consumer.ts', 'if (bytes + size + Buffer.byteLength(marker) > SCENARIO_REPLAY_LIMITS.outputBytes)', 'if (false)'),
 ('human-turn-ui', 'src/tui/agent-event-reducer.ts', 'return { ...state, scenarioOperation: action.operationId, status: "running", runStartedAt: Date.now(), aborting: false, abortArmed: false };', 'return state;'),
 ('session-birth-trust', 'src/runtime/scenario-consumer.ts', 'if (!owned || owned.birth !== sessionBirth)', 'if (!owned)'),
]
env = dict(os.environ)
env.pop('ATOMIC_AGENT_SCENARIO_REPLAY_E2E', None)
env.pop('ATOMIC_AGENT_SCENARIO_REPLAY_FS', None)
def run(name):
    report = out / ('mutation-' + name + '.json')
    command = ['node', str(repo / 'node_modules/vitest/vitest.mjs'), 'run', *tests, '--reporter=json', '--outputFile=' + str(report)]
    with (out / ('mutation-' + name + '.log')).open('wb') as log:
        result = subprocess.run(command, cwd=repo, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=180)
    data = json.loads(report.read_text(encoding='utf-8-sig'))
    failed = [a for f in data['testResults'] for a in f['assertionResults'] if a['status'] == 'failed']
    meaningful = [a for a in failed if not any(term in '\n'.join(a.get('failureMessages', [])) for term in ['timed out', 'Failed to resolve', 'Transform failed', 'SyntaxError'])]
    return {'name': name, 'exit': result.returncode, 'passed': data['numPassedTests'], 'failed': data['numFailedTests'], 'killed': bool(meaningful), 'failures': [a['fullName'] for a in meaningful]}
baseline = run('baseline')
if baseline['exit'] != 0: raise SystemExit('Baseline failed; do not score mutations')
results = []
for name, relative, before, after in cases:
    target = (repo / relative).resolve()
    if not target.is_relative_to(repo): raise RuntimeError('escaped mutation checkout')
    original = target.read_bytes()
    source = original.decode('utf-8')
    if source.count(before) != 1: raise RuntimeError(f'{name}: expected one anchor, found {source.count(before)}')
    try:
        target.write_bytes(source.replace(before, after).encode('utf-8'))
        row = run(name); results.append(row); print(json.dumps(row), flush=True)
        (out / 'mutations-summary.json').write_text(json.dumps({'baseline': baseline, 'introduced': len(results), 'killed': sum(r['killed'] for r in results), 'results': results}, indent=2), encoding='utf-8')
    finally: target.write_bytes(original)

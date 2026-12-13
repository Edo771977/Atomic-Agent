"""Simulated guard mutations. Run only with no other test command on the checkout."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

root, out = (Path(value).resolve() for value in sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
tests = [
    'src/runtime/scenario-consumer.test.ts',
    'src/runtime/scenario-store-admission.test.ts',
    'src/runtime/scenario-turn.test.ts',
    'src/tui/scenario-menu.test.ts',
    'src/tui/chat-orchestrator.test.ts',
    'src/tui/scenario-orchestrator.test.ts',
]
cases = [
    ('store-question', 'src/runtime/composition/runtime-tool-catalog.ts',
     '? storeRead(tool, args, ctx, targetTool) : normalRead(tool, args, ctx, targetTool)',
     '? normalRead(tool, args, ctx, targetTool) : normalRead(tool, args, ctx, targetTool)'),
    ('store-exact-path', 'src/runtime/composition/runtime-tool-catalog.ts',
     'args.path === storeFile() &&', 'true &&'),
    ('store-physical-path', 'src/runtime/composition/runtime-tool-catalog.ts',
     'join(canonical(config.paths.stateDir), "scenarios", "store.json")',
     'join(config.paths.stateDir, "scenarios", "store.json")'),
    ('session-isolation', 'src/runtime/composition/runtime-turn-service.ts',
     'restoreGrants = deps.scenarioApprovals?.isolateSessionGrants(fresh.id);',
     'restoreGrants = undefined;'),
    ('explicit-revocation', 'src/approval/approval-gate.ts',
     'putBack(!boundary.revoked)', 'putBack(true)'),
    ('session-restoration', 'src/runtime/composition/runtime-turn-service.ts',
     'restoreGrants?.();', '/* mutation: no restoration */'),
    ('browser-human', 'src/approval/explicit-browser-approval.ts',
     'scope.getStore() === true &&', 'false &&'),
    ('read-roots-restoration', 'src/approval/read-scope-grants.ts',
     'if (restoreOriginal && previous) this.rootsBySession.set(sessionId, previous);',
     '/* mutation: previous roots lost */'),
    ('write-turn-restoration', 'src/approval/turn-write-grants.ts',
     'if (restoreOriginal) this.turns.set(sessionId, previous);',
     'if (false) this.turns.set(sessionId, previous);'),
    ('default-off-menu', 'src/tui/menu/menu-registry.ts',
     'if (!enabled) return MENU;', 'if (false) return MENU;'),
    ('default-off-command-name', 'src/tui/commands/slash-commands.ts',
     'for (const cmd of availableCommands())', 'for (const cmd of toSlashCommands(true))'),
    ('deferred-chat-no-write', 'src/tui/chat-orchestrator.ts',
     '    const session = this.ensureSession();\n    const controller = new AbortController();',
     '    const session = this.ensureSession();\n    this.runtime.sessionStore.save(session);\n    const controller = new AbortController();'),
    ('deferred-object-owner', 'src/runtime/composition/runtime-session-services.ts',
     'const born = deferred.get(state);',
     'const born = deferred.get(state) ?? { id: state.id, birth: sessionBirthId(state) };'),
    ('deferred-id-pin', 'src/runtime/composition/runtime-session-services.ts',
     'born.id === state.id', 'true'),
    ('deferred-birth-pin', 'src/runtime/composition/runtime-session-services.ts',
     'born.birth === sessionBirthId(state)', 'true'),
    ('deferred-existing-row', 'src/session/session-store.ts',
     'this.selectStmt.get(state.id) === undefined && this.acceptSessionBirth(state)', 'this.acceptSessionBirth(state)'),
    ('deferred-retired-birth', 'src/runtime/composition/runtime-turn-service.ts',
     'sessionStore.canAcceptSessionBirth?.(session) === true', 'true'),
]
env = dict(os.environ)
env.pop('ATOMIC_AGENT_SCENARIO_REPLAY_E2E', None)
env.pop('ATOMIC_AGENT_SCENARIO_REPLAY_FS', None)
rows = []

def run(name):
    report = out / ('correction-mutation-' + name + '.json')
    cmd = ['npx', 'vitest', 'run', *tests, '--reporter=json', '--outputFile=' + str(report)]
    if os.name == 'nt':
        cmd = ['cmd', '/c', *cmd]
    with (out / ('correction-mutation-' + name + '.log')).open('wb') as log:
        result = subprocess.run(cmd, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT)
    data = json.loads(report.read_text(encoding='utf-8-sig'))
    failed = [t for s in data['testResults'] for t in s['assertionResults'] if t['status'] == 'failed']
    return result.returncode, data, failed

code, baseline, failures = run('baseline')
assert code == 0 and not failures, 'baseline must pass'
for name, path, old, new in cases:
    file = root / path
    original = file.read_bytes()
    source = original.decode('utf-8')
    assert source.count(old) == 1, (name, source.count(old))
    try:
        file.write_bytes(source.replace(old, new).encode('utf-8'))
        code, data, failures = run(name)
        messages = '\n'.join(str(t['failureMessages']) for t in failures)
        killed = code != 0 and bool(failures) and not any(x in messages for x in ['timed out', 'TimeoutError', 'SyntaxError', 'Cannot find module', 'STACK_TRACE_ERROR'])
        killed = killed and all(t.get('duration', 0) < 15000 for t in failures)
        rows.append(dict(name=name, file=path, killed=killed, passed=data['numPassedTests'], failed=data['numFailedTests'], tests=[t['fullName'] for t in failures], originalSHA256=hashlib.sha256(original).hexdigest()))
        print(name, 'killed' if killed else 'NOT KILLED', flush=True)
    finally:
        file.write_bytes(original)
summary = dict(type='simulata', baseline=dict(passed=baseline['numPassedTests'], failed=baseline['numFailedTests']), introduced=len(rows), killed=sum(r['killed'] for r in rows), cases=rows)
(out / 'correction-mutations-summary.json').write_bytes((json.dumps(summary, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
assert summary['killed'] == summary['introduced'], 'surviving or invalid mutations'

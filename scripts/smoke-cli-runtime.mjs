/** Inert real-entry smoke. Run only in a disposable OS account/container. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.argv.includes('--disposable-account')) {
  throw new Error('Run with --disposable-account in a disposable OS account; discovery deliberately uses the real account home.');
}
const { ApprovalGate } = await import('../src/approval/approval-gate.ts');
const { createToolExecution, runInToolExecution } = await import('../src/approval/tool-execution-context.ts');
const { spawnToolRunner } = await import('../src/sandbox/tool-runner.ts');
const { spawnAttestedCommand } = await import('../src/sandbox/spawn-attested-command.ts');
const stateDir = mkdtempSync(join(tmpdir(), 'atag-real-cli-smoke-'));
const loader = import.meta.resolve('tsx');
const cli = fileURLToPath(new URL('../src/cli/index.ts', import.meta.url));
const cliArgs = operation => ['--import', loader, cli, ...operation];
const capture = child => {
  let stdout = '', stderr = '';
  child.stdout.on('data', bytes => { stdout += bytes; }); child.stderr.on('data', bytes => { stderr += bytes; }); child.stdin.end();
  return new Promise((resolve, reject) => { child.on('error', reject); child.on('close', code => resolve({ code, stdout, stderr })); });
};
let prompts = 0;
const gate = new ApprovalGate({ level: 5, emit: request => {
  prompts++; assert.equal(request.oneShot, true); assert.equal(request.category, 'shell_dangerous');
  gate.resolve({ approvalId: request.approvalId, approved: true });
} });
const inside = operation => {
  const context = createToolExecution({ approvals: gate, sessionId: 'real-cli-smoke', tool: 'os.shell.run', workdir: stateDir, stateDir, signal: new AbortController().signal });
  const script = `const r=require('node:child_process').spawnSync(${JSON.stringify(process.execPath)},${JSON.stringify(cliArgs(operation))},{env:{},stdio:'inherit'});process.exitCode=r.status??1`;
  return runInToolExecution(context, () => capture(spawnAttestedCommand(process.execPath, ['-e', script], { cwd: stateDir, env: { ATOMIC_AGENT_TOOL_CHILD: '1' } })));
};
try {
  const held = spawnToolRunner(process.execPath, ['-e', "console.log('ready');setTimeout(()=>{},4000)"], { cwd: stateDir, env: {}, stateDir });
  const ready = new Promise(resolve => held.stdout.once('data', resolve));
  const heldDone = capture(held); await ready;
  const outside = await capture(spawn(process.execPath, cliArgs(['import', '--help']), { cwd: stateDir, env: {}, windowsHide: true }));
  assert.equal(outside.code, 0, outside.stderr); assert.equal(prompts, 0); assert.match(outside.stdout, /import/);
  await heldDone;
  const operation = ['config', 'set', '__runtime_inert_unknown__', '1'];
  const approved = await inside(operation);
  assert.equal(approved.code, 1, approved.stderr); assert.equal(prompts, 1); assert.match(approved.stderr, /unknown/i);
  const imported = await inside(['import', 'atomic-agent', '--source', stateDir, '--yes']);
  assert.equal(imported.code, 1, imported.stderr); assert.match(imported.stderr, /Only the operator can import/); assert.equal(prompts, 2);
  const hard = await inside(['policy', 'show']);
  assert.equal(hard.code, 1, hard.stderr); assert.match(hard.stderr, /operator/); assert.equal(prompts, 2);
  const unavailable = await capture(spawnToolRunner(process.execPath, cliArgs(operation), { cwd: stateDir, env: {}, stateDir }));
  assert.equal(unavailable.code, 77, unavailable.stderr); assert.match(unavailable.stderr, /consent/); assert.equal(prompts, 2);
  process.stdout.write(JSON.stringify({ realCli: true, erasedEnvironment: true, approvedPrompts: prompts, outsideRunner: 0, hardRefusal: 1, unavailable: 77 }) + '\n');
} finally { rmSync(stateDir, { recursive: true, force: true }); }

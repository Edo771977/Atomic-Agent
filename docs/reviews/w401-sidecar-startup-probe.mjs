/** Offline startup prerequisite only: no sessions, models, tools or real state. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const main = join(root, 'dist/sidecar/main.js');
if (!existsSync(main)) throw new Error('Build the root package before running the startup probe.');
const tempParent = resolve(tmpdir());
const probeRoot = mkdtempSync(join(tempParent, 'w401-sidecar-startup-'));
const maxCaptureBytes = 64 * 1024;
const deadlineMs = 15_000;

async function probe(binary, ping = false) {
  const result = { exitCode: null, signal: null, timedOut: false, spawnFailed: false,
    responseReceived: false, stdoutBytes: 0, stderrBytes: 0 };
  let captured = Buffer.alloc(0);
  const child = spawn(process.execPath, [binary], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ATOMIC_AGENT_STATE_DIR: join(probeRoot, 'state'), ATOMIC_AGENT_OFFLINE: '1' },
  });
  child.stdin.on('error', () => {});
  child.stdout.on('data', chunk => {
    result.stdoutBytes += chunk.length;
    captured = Buffer.from(Buffer.concat([captured, chunk]).subarray(-maxCaptureBytes));
    if (ping && !result.responseReceived) {
      for (const line of captured.toString('utf8').split('\n')) {
        try {
          const value = JSON.parse(line);
          if (value.kind === 'response' && value.correlationId === 'w401-startup-ping' && value.ok === true) {
            result.responseReceived = true;
            child.stdin.end(JSON.stringify({ kind: 'request', id: 'w401-startup-shutdown', type: 'shutdown', payload: {} }) + '\n');
          }
        } catch { /* Do not publish boot logs or partial frames. */ }
      }
    }
  });
  child.stderr.on('data', chunk => { result.stderrBytes += chunk.length; });
  child.once('error', () => { result.spawnFailed = true; });
  if (ping) child.stdin.write(JSON.stringify({ kind: 'request', id: 'w401-startup-ping', type: 'ping', payload: {} }) + '\n');
  const timer = setTimeout(() => { result.timedOut = true; child.kill('SIGKILL'); }, deadlineMs);
  await new Promise(resolveExit => child.once('close', (code, signal) => {
    result.exitCode = code; result.signal = signal; resolveExit();
  }));
  clearTimeout(timer);
  if (!ping) {
    try { result.guard = JSON.parse(captured.toString('utf8')); }
    catch { result.guard = null; }
  }
  return result;
}

try {
  const guardSource = `import { pathToFileURL } from 'node:url';
const invokedDirectly = import.meta.url === \`file://\${process.argv[1]}\`;
console.log(JSON.stringify({ naiveComparison: invokedDirectly, canonicalComparison: import.meta.url === pathToFileURL(process.argv[1]).href }));
`;
  const guards = {};
  for (const name of ['plain', 'with space']) {
    const path = join(probeRoot, `${name}.mjs`);
    writeFileSync(path, guardSource);
    guards[name] = await probe(path);
  }
  const actualMain = await probe(main, true);
  const source = readFileSync(join(root, 'src/sidecar/main.ts'));
  const blocked = !actualMain.responseReceived && actualMain.exitCode === 0 && !actualMain.timedOut
    && guards.plain.guard?.naiveComparison === false && guards.plain.guard?.canonicalComparison === true;
  console.log(JSON.stringify({ platform: process.platform, node: process.version,
    inheritedToolChildMarker: Object.keys(process.env).some(key => key.toUpperCase() === 'ATOMIC_AGENT_TOOL_CHILD' && process.env[key] !== undefined),
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    status: blocked ? 'blocked_entrypoint' : actualMain.responseReceived ? 'startup_passed' : 'startup_failed',
    deadlineMs, maxCaptureBytes, guards, actualMain }, null, 2));
  if (!actualMain.responseReceived) process.exitCode = 1;
} finally {
  // Only the absolute random directory created above can be removed.
  if (dirname(probeRoot) !== tempParent) throw new Error('Unexpected probe directory.');
  rmSync(probeRoot, { recursive: true, force: true });
}

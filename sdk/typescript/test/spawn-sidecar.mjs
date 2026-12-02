// Inert startup/shutdown ownership peer: no runtime, network, model or state.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
appendFileSync(process.env.W401_CHILD_START_LOG, JSON.stringify({ pid: process.pid }) + '\n');
let serial = 0;
const reply = (r, payload) => process.stdout.write(JSON.stringify({ kind: 'response', id: String(++serial), correlationId: r.id, ok: true, payload }) + '\n');
createInterface({ input: process.stdin }).on('line', line => {
  const r = JSON.parse(line);
  if (r.type === 'ping') reply(r, { ok: true });
  else if (r.type === 'shutdown') { reply(r, { ok: true }); process.stdout.end(() => process.exit(0)); }
}).on('close', () => process.exit(0));

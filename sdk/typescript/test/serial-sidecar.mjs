// Inert integration peer. Uses the fork's actual FIFO, without booting a
// runtime, model, tools, stores or credentials.
import { TurnController } from '../../../src/runtime/turn-controller.ts';
import { createInterface } from 'node:readline';
const fifo = new TurnController();
let sessionId = '';
let serial = 0;
let controller = new AbortController();
let gate;
let releaseCancelAck;
let lateOnCancel = false;
let turns = 0;
let cancels = 0;
let sends = 0;
const approvals = new Map();
const answers = [];
const pending = new Set();
const emit = (type, payload) => process.stdout.write(JSON.stringify({ kind: 'event', id: `${++serial}`, type, payload }) + '\n');
const respond = (r, payload, error) => process.stdout.write(JSON.stringify({ kind: 'response', id: `${++serial}`, correlationId: r.id, ok: !error, payload, ...(error ? { error } : {}) }) + '\n');
const waitAbort = signal => new Promise(resolve => {
  if (signal.aborted) resolve();
  else signal.addEventListener('abort', resolve, { once: true });
});
async function handle(r) {
  const p = r.payload ?? {};
  if (r.type === 'start_session') {
    controller.abort();
    await Promise.allSettled([...pending]);
    controller = new AbortController();
    sessionId = `session-${++serial}`;
    respond(r, { sessionId });
  } else if (r.type === 'send_message') {
    sends++;
    const ownSession = p.sessionId;
    const signal = controller.signal;
    const running = fifo.enqueue({ sessionId: ownSession, origin: 'sidecar', signal, run: async () => {
      emit('user_message', { sessionId: ownSession, text: p.text });
      emit('turn_started', { sessionId: ownSession, turnIndex: turns });
      let text = p.text;
      if (p.text.startsWith('approval')) {
        const approvalId = `approval-${turns}`;
        const decision = new Promise(resolve => approvals.set(approvalId, resolve));
        const payload = { sessionId: ownSession, approvalId, tool: 'fixture', reason: 'One explicit decision', canAlways: true };
        if (p.text === 'approval-unowned') delete payload.sessionId;
        if (p.text === 'approval-delayed') await new Promise(resolve => setTimeout(resolve, 25));
        emit('approval_request', payload);
        if (p.text === 'approval-duplicate') emit('approval_request', payload);
        const answer = await Promise.race([decision, waitAbort(signal).then(() => ({ approved: false }))]);
        text = answer.approved ? 'approved' : 'denied';
      } else if (p.text === 'gate' || p.text === 'gate-late') {
        lateOnCancel = p.text === 'gate-late';
        await Promise.race([new Promise(resolve => { gate = resolve; }), waitAbort(signal)]);
        gate = undefined;
      } else if (p.text === 'overflow-events' || p.text === 'overflow-history') {
        for (let i = 0; i < 50; i++) emit('assistant_delta', { sessionId: ownSession, text: `delta-${i}` });
        await waitAbort(signal);
      } else if (p.text === 'large-frame') {
        process.stdout.write('x'.repeat(4096));
        await waitAbort(signal);
      } else if (p.text === 'malformed') {
        process.stdout.write('{private-fixture-token C:\\private\\file}\n');
        await waitAbort(signal);
      } else if (p.text === 'exit') {
        process.stderr.write('private-fixture-token C:\\private\\file '.repeat(1000), () => process.exit(3));
        await new Promise(() => {});
      } else if (p.text === 'stderr-live') {
        process.stderr.write('界'.repeat(20_000));
        await Promise.race([new Promise(resolve => { gate = resolve; }), waitAbort(signal)]);
        gate = undefined;
      } else if (p.text === 'closed-error' || p.text === 'unknown-error') {
        respond(r, {}, { code: p.text === 'closed-error' ? 'invalid_params' : 'private-fixture-token', message: 'private-fixture-token C:\\private\\file' });
        return;
      }
      if (!signal.aborted) emit('assistant_reply', { sessionId: ownSession, text });
      turns++;
      respond(r, { reason: signal.aborted ? 'cancelled' : 'reply', turnCount: turns, stepCount: 1 });
    } });
    pending.add(running);
    try { await running; }
    catch { respond(r, {}, { code: 'handler_failed', message: 'The request failed.' }); }
    finally { pending.delete(running); }
  } else if (r.type === 'approval_response') {
    answers.push(p);
    const decide = approvals.get(p.approvalId);
    approvals.delete(p.approvalId);
    decide?.(p);
    respond(r, { resolved: true });
  } else if (r.type === 'cancel') {
    if (process.env.W401_CANCEL_DELAY) await new Promise(resolve => setTimeout(resolve, Number(process.env.W401_CANCEL_DELAY)));
    cancels++;
    const old = controller;
    controller = new AbortController();
    if (lateOnCancel) {
      emit('assistant_delta', { sessionId, text: 'late delta after cancel' });
      emit('assistant_reply', { sessionId, text: 'late reply after cancel' });
      emit('approval_request', { sessionId, approvalId: 'late-approval', tool: 'fixture', reason: 'after cancel' });
      lateOnCancel = false;
    }
    old.abort();
    if (process.env.W401_CANCEL_ACK_WAIT === '1') await new Promise(resolve => { releaseCancelAck = resolve; });
    respond(r, { cancelled: true });
  } else if (r.type === 'steer_message') {
    if (p.text === 'release-cancel') { releaseCancelAck?.(); releaseCancelAck = undefined; }
    gate?.();
    respond(r, { steered: Boolean(gate) });
  } else if (r.type === 'get_session') {
    respond(r, { sessionId, sends, cancels, answers, turns });
  } else if (r.type === 'ping') {
    if (!process.env.W401_IGNORE_PING) respond(r, { ok: true, version: 'fixture', stateDir: 'fixture', llamaUrl: 'fixture' });
  } else if (r.type === 'shutdown') {
    controller.abort();
    respond(r, { ok: true });
    process.stdout.end(() => process.exit(0));
  } else respond(r, {}, { code: 'unknown_method', message: 'Unknown request method.' });
}
createInterface({ input: process.stdin }).on('line', line => {
  try { void handle(JSON.parse(line)); } catch { process.exitCode = 2; }
}).on('close', () => { controller.abort(); process.exit(0); });

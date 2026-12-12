// Explicit test-only instrumentation. Emits operation names/status only, never arguments or data.
const cp = require('node:child_process'), fs = require('node:fs');
const mark = (name, status) => process.stderr.write(`A2-${name}:${status}\n`);
mark('preload', 'ok');
process.on('uncaughtExceptionMonitor', e => mark('uncaught', ['EACCES', 'EPERM', 'ENOENT', 'EINVAL'].includes(e.code) ? e.code : 'UNKNOWN'));
setInterval(() => mark('tick', 'ok'), 1000).unref();
for (const name of ['spawn', 'fork']) {
  const original = cp[name];
  cp[name] = function (...args) {
    mark(name, 'start');
    try {
      const child = Reflect.apply(original, this, args); mark(name, 'ok');
      child.once('spawn', () => mark('child', 'ok'));
      child.once('error', e => mark('child', ['EACCES', 'EPERM', 'ENOENT', 'EINVAL'].includes(e.code) ? e.code : 'UNKNOWN'));
      child.once('exit', code => mark('child', `exit${code}`));
      return child;
    } catch (e) { mark(name, ['EACCES', 'EPERM', 'ENOENT', 'EINVAL'].includes(e.code) ? e.code : 'UNKNOWN'); throw e; }
  };
}
for (const name of ['watch', 'mkdirSync', 'mkdtempSync', 'writeFileSync']) {
  const original = fs[name];
  fs[name] = function (...args) {
    const operation = name.toLowerCase(); mark(operation, 'start');
    try { const result = Reflect.apply(original, this, args); mark(operation, 'ok'); return result; }
    catch (e) { mark(operation, ['EACCES', 'EPERM', 'ENOENT', 'EINVAL'].includes(e.code) ? e.code : 'UNKNOWN'); throw e; }
  };
}
require('node:module').syncBuiltinESMExports();

// Destination-specific, test-only NetLog dependency inventory. No aggregate inference.
export function destinationChains(log, port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid local spy port');
  const names = new Map(Object.entries(log.constants.logEventTypes).map(([name, id]) => [id, name]));
  const key = source => `${source.type}:${source.id}`;
  const rows = new Map(), adjacent = new Map();
  const add = source => { const id = key(source); if (!rows.has(id)) rows.set(id, { source, events: [] }); return id; };
  const endpoints = new Set([`127.0.0.1:${port}`, `[::1]:${port}`, `localhost:${port}`]);
  const destination = value => {
    if (typeof value === 'string') {
      if (endpoints.has(value)) return true;
      try { const url = new URL(value); return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && Number(url.port) === port; } catch { return false; }
    }
    return Array.isArray(value) ? value.some(destination) : value && typeof value === 'object' ? Object.values(value).some(destination) : false;
  };
  const dependencies = (value, result = []) => {
    if (!value || typeof value !== 'object') return result;
    for (const [field, nested] of Object.entries(value)) {
      if (field === 'source_dependency' && nested && Number.isInteger(nested.id) && Number.isInteger(nested.type)) result.push(nested);
      else if (nested && typeof nested === 'object') dependencies(nested, result);
    }
    return result;
  };
  for (const event of log.events) {
    const id = add(event.source); rows.get(id).events.push(event);
    for (const dep of dependencies(event.params)) {
      const peer = add(dep); if (!adjacent.has(id)) adjacent.set(id, new Set()); if (!adjacent.has(peer)) adjacent.set(peer, new Set()); adjacent.get(id).add(peer); adjacent.get(peer).add(id);
    }
  }
  const roots = [...rows.entries()].filter(([, row]) => row.events.some(event => /^(?:TCP_CONNECT|TCP_CONNECT_ATTEMPT)$/.test(names.get(event.type)) && destination(event.params)));
  return roots.map(([id, socket]) => {
    const pending = [[id]], visited = new Set([id]), paths = [];
    while (pending.length && visited.size <= 2000) {
      const path = pending.shift(), current = rows.get(path.at(-1));
      const terminal = current.events.some(event => names.get(event.type) === 'URL_REQUEST_START_JOB' && destination(event.params)) || (current.events.some(event => event.params?.is_preconnect === true) && current.events.some(event => destination(event.params)));
      if (path.length > 1 && terminal) {
        paths.push(path.map(item => ({ source: rows.get(item).source, events: [...new Set(rows.get(item).events.map(event => names.get(event.type)))], times: [rows.get(item).events[0]?.time, rows.get(item).events.at(-1)?.time] })));
        continue;
      }
      if (path.length >= 10) continue;
      for (const next of adjacent.get(path.at(-1)) ?? []) if (!visited.has(next)) { visited.add(next); pending.push([...path, next]); }
    }
    return { socket: socket.source, tcpEvents: socket.events.filter(event => /TCP_CONNECT/.test(names.get(event.type))).map(event => ({ name: names.get(event.type), time: event.time, phase: event.phase })), paths,
      neighborhood: [...visited].map(item => ({ source: rows.get(item).source, events: [...new Set(rows.get(item).events.map(event => names.get(event.type)))], preconnect: rows.get(item).events.some(event => event.params?.is_preconnect === true), destination: rows.get(item).events.some(event => destination(event.params)) })) };
  });
}

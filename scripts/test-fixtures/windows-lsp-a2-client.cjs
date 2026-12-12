// Test-only client. Never emit source, response payloads, paths or server log text.
function fileKey(uri) {
  try { const u = new URL(uri); return u.protocol === 'file:' && !u.hostname ? decodeURIComponent(u.pathname).toLowerCase() : null; }
  catch { return null; }
}
function diagnosticMatches(params, uri, version, changed) {
  return changed && fileKey(uri) !== null && fileKey(params.uri) === fileKey(uri)
    && (params.version === undefined || params.version === version)
    && Array.isArray(params.diagnostics) && params.diagnostics.some(d => d.code === 2322);
}
module.exports = { diagnosticMatches };

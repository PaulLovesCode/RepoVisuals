/**
 * End-to-end smoke check for the RepoVision API.
 * Usage: node scripts/smoke.mjs [repositoryUrl]
 * Requires the server running at http://localhost:4000 (or API_BASE env).
 */
const base = process.env.API_BASE || 'http://localhost:4000';
const repo = process.argv[2] || 'https://github.com/expressjs/body-parser';

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
}

async function request(path, init) {
  const res = await fetch(`${base}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${init?.method || 'GET'} ${path} -> ${res.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

const health = await request('/api/health');
assert(health.status === 'ok', 'health endpoint');

console.log(`Analyzing ${repo} ...`);
const analysis = await request('/api/repositories/analyze', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ repositoryUrl: repo }),
});
const { id, graph, summary } = analysis;
assert(typeof id === 'string' && id.length > 0, 'analysis id');
assert(Array.isArray(graph.nodes) && graph.nodes.length > 0, 'graph nodes');
assert(Array.isArray(graph.edges), 'graph edges');
assert(summary.stats.files > 0, 'file count');

const files = await request(`/api/analysis/${id}/files`);
const symbols = await request(`/api/analysis/${id}/symbols`);
assert(files.length > 0, 'files endpoint');
assert(Array.isArray(symbols), 'symbols endpoint');

const firstFile = files.find((f) => f.symbolCount > 0) || files[0];
const source = await request(
  `/api/analysis/${id}/source?path=${encodeURIComponent(firstFile.path)}`
);
assert(typeof source.content === 'string' && source.content.length > 0, 'real source content');
assert(source.content.includes('\n'), 'source has multiple lines');

const symbol = symbols.find((s) => s.file === firstFile.path);
if (symbol) {
  const selected = await request(
    `/api/analysis/${id}/source?path=${encodeURIComponent(firstFile.path)}&symbol=${encodeURIComponent(symbol.id)}`
  );
  assert(selected.selection?.startLine === symbol.location.startLine, 'symbol source selection');
}

const importedFileId = graph.edges.find((e) => e.relation === 'imports')?.target;
const fileNode = graph.nodes.find((n) => n.id === importedFileId) || graph.nodes.find((n) => n.type === 'file');
assert(fileNode, 'file node exists');
const impact = await request(
  `/api/analysis/${id}/impact/${encodeURIComponent(fileNode.id)}`
);
assert(impact.direct !== undefined && impact.indirect !== undefined, 'impact result');
assert(impact.potentialOnly === true, 'impact potential-only flag');

const traversal = await fetch(
  `${base}/api/analysis/${id}/source?path=${encodeURIComponent('../../etc/passwd')}`
);
assert(traversal.status === 400 || traversal.status === 404, 'path traversal rejected');

const badUrl = await fetch(`${base}/api/repositories/analyze`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ repositoryUrl: 'https://example.com/owner/repo' }),
});
assert(badUrl.status === 400, 'invalid GitHub URL rejected');

const del = await request(`/api/analysis/${id}`, { method: 'DELETE' });
assert(del.success === true, 'delete analysis');

const missing = await fetch(`${base}/api/analysis/${id}`);
assert(missing.status === 404, 'analysis removed after delete');

console.log('PASS');
console.log(JSON.stringify({
  repository: `${graph.repository.owner}/${graph.repository.name}@${graph.repository.branch}`,
  stats: summary.stats,
  nodesByType: graph.nodes.reduce((acc, n) => ((acc[n.type] = (acc[n.type] || 0) + 1), acc), {}),
  edgesByRelation: graph.edges.reduce((acc, e) => ((acc[e.relation] = (acc[e.relation] || 0) + 1), acc), {}),
  warnings: summary.warnings,
  sampleSource: `${firstFile.path} (${source.content.split('\n').length} lines)`,
  sampleImpact: { root: impact.root, direct: impact.direct.length, indirect: impact.indirect.length },
}, null, 2));

/** Fast offline self-check for the analysis engine. Run: npm test */
import assert from 'node:assert/strict';
import { analyzeFlows } from '../server/src/algorithms/flowAnalyzer.ts';
import { analyzeOverview } from '../server/src/algorithms/overviewAnalyzer.ts';
import { analyzeImpact } from '../server/src/algorithms/impactAnalyzer.ts';
import { parseFile } from '../server/src/analyzer/astParser.ts';
import { buildGraph } from '../server/src/analyzer/graphBuilder.ts';
import { resolveImport } from '../server/src/analyzer/dependencyResolver.ts';
import { analysisRateLimit } from '../server/src/middleware/rateLimit.ts';
import { buildDiagram } from '../server/src/services/diagram.service.ts';
import { parseDiffTarget } from '../server/src/services/diffImpact.service.ts';
import { answerCodebaseQuestion } from '../server/src/services/ask.service.ts';
import { buildArchitectureMarkdown } from '../client/src/utils/diagramExport.ts';
import { buildBragAdStory } from '../client/src/utils/bragAdStory.ts';
import { buildVoiceoverScript } from '../client/src/services/bragVideo.ts';
import { computeRepoInsights } from '../client/src/utils/repoInsights.ts';
import type { RepositoryRef } from '../shared/graph.types';

const repository: RepositoryRef = {
  owner: 'demo',
  name: 'app',
  branch: 'main',
  url: 'https://github.com/demo/app',
  isPrivate: false,
};

// CommonJS and dynamic imports are real dependencies.
const parsed = parseFile(
  'src/a.js',
  ["const helper = require('./helper');", 'export function go() { return import("./lazy.js"); }'].join('\n'),
);
assert.deepEqual(parsed.imports.map((item) => item.moduleSpecifier), ['./helper', './lazy.js']);

// Relative imports resolve against the analyzed file set.
const paths = new Set(['src/helper.ts', 'src/services/user.ts']);
assert.deepEqual(resolveImport('src/a.ts', './helper', paths), { kind: 'local', path: 'src/helper.ts' });
assert.deepEqual(resolveImport('src/a.ts', 'react', paths), { kind: 'external', name: 'react' });

// Database and API nodes require source evidence.
const files = [
  { path: 'src/models/User.ts', language: 'typescript', content: 'export class User { id!: number; }' },
  {
    path: 'src/routes/users.ts',
    language: 'typescript',
    content: "import { User } from '../models/User';\nrouter.get('/users', () => User);",
  },
];
const built = buildGraph(
  repository,
  files,
  files.map((file) => parseFile(file.path, file.content)),
);
assert.ok(built.graph.nodes.some((node) => node.id === 'module:database' && node.confidence === 'inferred'));
assert.ok(built.graph.nodes.some((node) => node.type === 'database_model'));
assert.ok(built.graph.nodes.some((node) => node.type === 'api_route' && node.name === 'GET /users'));
assert.ok(built.graph.edges.some((edge) => edge.relation === 'uses_model'));

// Impact is a reverse traversal: the imported model is used by the route file.
const impact = analyzeImpact(built.graph, 'file:src/models/User.ts');
assert.ok(impact.direct.some((item) => item.nodeId === 'file:src/routes/users.ts'));
assert.equal(impact.potentialOnly, true);

// Python files get real imports, declarations and a language label.
const pythonFiles = [
  {
    path: 'src/services/user.py',
    language: 'python',
    content: 'from ..models.user import User\n\ndef get_user():\n    return User\n',
  },
  {
    path: 'src/models/user.py',
    language: 'python',
    content: 'class User:\n    def save(self):\n        pass\n',
  },
];
const pythonParsed = pythonFiles.map((file) => parseFile(file.path, file.content));
assert.equal(pythonParsed[0]!.imports[0]!.moduleSpecifier, '../models/user');
assert.ok(pythonParsed[1]!.declarations.some((item) => item.kind === 'method' && item.parentName === 'User'));
const pythonGraph = buildGraph(repository, pythonFiles, pythonParsed).graph;
assert.equal(pythonGraph.nodes.find((node) => node.path === 'src/services/user.py')?.language, 'python');
assert.ok(
  pythonGraph.edges.some(
    (edge) =>
      edge.relation === 'imports' &&
      edge.source === 'file:src/services/user.py' &&
      edge.target === 'file:src/models/user.py',
  ),
);

// Deep relative imports, packages, aliases, docstrings and class scope.
const edgePyFiles = [
  {
    path: 'src/deep/nested/mod.py',
    language: 'python',
    content: [
      'import os, sys as system',
      'from ...pkg import Thing',
      'from . import helper',
      'from lib import helper as h',
      '"""',
      'class Fake:',
      '    def nope(self): pass',
      '"""',
      'class A:',
      '    def method(self): pass',
      'def inner():',
      '    pass',
    ].join('\n'),
  },
  { path: 'src/pkg/__init__.py', language: 'python', content: 'class Thing: pass' },
  { path: 'src/deep/nested/helper.py', language: 'python', content: 'def helper(): pass' },
];
const edgeParsed = edgePyFiles.map((file) => parseFile(file.path, file.content));
const edgeImports = edgeParsed[0]!.imports;
assert.deepEqual(edgeImports.filter((item) => item.moduleSpecifier === 'os' || item.moduleSpecifier === 'sys').map((item) => [item.moduleSpecifier, item.names[0]]), [
  ['os', 'os'],
  ['sys', 'system'],
]);
assert.ok(edgeImports.some((item) => item.moduleSpecifier === '../../pkg'));
assert.ok(edgeImports.some((item) => item.moduleSpecifier === './helper'));
assert.ok(edgeImports.some((item) => item.moduleSpecifier === 'lib' && item.names[0] === 'h'));
assert.ok(!edgeParsed[0]!.declarations.some((item) => item.name === 'Fake' || item.name === 'nope'));
assert.ok(edgeParsed[0]!.declarations.some((item) => item.name === 'inner' && item.kind === 'function' && !item.parentName));
const edgeGraph = buildGraph(repository, edgePyFiles, edgeParsed).graph;
assert.ok(edgeGraph.edges.some((edge) => edge.relation === 'imports' && edge.target === 'file:src/pkg/__init__.py'));
assert.ok(edgeGraph.edges.some((edge) => edge.relation === 'imports' && edge.target === 'file:src/deep/nested/helper.py'));

// API flows use import evidence and label their ordering as inferred.
const flowFiles = [
  {
    path: 'src/routes/users.ts',
    language: 'typescript',
    content: "import { list } from '../services/userService';\nrouter.get('/users', list);",
  },
  {
    path: 'src/services/userService.ts',
    language: 'typescript',
    content: "import { User } from '../models/User';\nexport function list() { return User; }",
  },
  { path: 'src/models/User.ts', language: 'typescript', content: 'export class User {}' },
];
const flowGraph = buildGraph(
  repository,
  flowFiles,
  flowFiles.map((file) => parseFile(file.path, file.content)),
).graph;
const flows = analyzeFlows(flowGraph);
assert.equal(flows.length, 1);
assert.deepEqual(flows[0]!.steps.map((step) => step.kind), ['route', 'service', 'model']);
assert.equal(flows[0]!.confidence, 'inferred');

// Overview groups real files and summarizes them without inventing claims.
const overview = analyzeOverview(flowGraph);
assert.ok(overview.components.some((component) => component.name === 'Services'));
assert.ok(overview.relationships.some((relationship) => relationship.count > 0));
assert.ok(overview.summary.includes('source files'));
assert.ok(overview.summary.includes('static evidence'));

// The flowchart falls back to real paths when no Gemini key is configured.
const originalKey = process.env.GEMINI_API_KEY;
delete process.env.GEMINI_API_KEY;
const staticDiagram = await buildDiagram(flowGraph, repository);
assert.equal(staticDiagram.source, 'static');
assert.ok(staticDiagram.nodes.length > 0);
assert.ok(staticDiagram.nodes.every((node) => node.paths.every((path) => flowGraph.nodes.some((item) => item.path === path))));
assert.ok(staticDiagram.nodes.every((node) => Boolean(node.tagline)));
assert.ok(Array.isArray(staticDiagram.walkthrough) && staticDiagram.walkthrough.length > 0);
assert.match(staticDiagram.mermaid, /^flowchart TD/);
assert.match(staticDiagram.mermaid, /\(\("Developer"\)\)/);
assert.match(staticDiagram.mermaid, /\[users\.ts\]/);
assert.match(staticDiagram.mermaid, /click n\d+ href "https:\/\/github\.com\/demo\/app\/blob\/main\//);

// Gemini may name and group, but invented paths are rejected and semantic labels are kept.
process.env.GEMINI_API_KEY = 'self-check-key';
const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => ({
  ok: true,
  json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify({
      summary: 'Three real areas connect through imports.',
      overview: 'A simple demo API that serves user records.',
      walkthrough: [
        { id: 's1', title: 'Request arrives at User API', explanation: 'The route accepts requests for users.', nodeIds: ['api', 'fake'], nextLabel: 'passes to' },
        { id: 's2', title: 'Service loads data', explanation: 'User service reads from User model.', nodeIds: ['svc', 'model'] },
      ],
      nodes: [
        { id: 'api', label: 'User API', tagline: 'Receives HTTP user requests', description: 'Routes', kind: 'entry', group: 'Backend', shape: 'rounded', paths: ['src/routes/users.ts'] },
        { id: 'svc', label: 'User service', tagline: 'Runs user business logic', description: 'Logic', kind: 'service', group: 'Backend', shape: 'box', paths: ['src/services/userService.ts'] },
        { id: 'model', label: 'User model', tagline: 'Stores user records', description: 'Data', kind: 'data', group: 'Storage', shape: 'cylinder', paths: ['src/models/User.ts'] },
        { id: 'fake', label: 'Ghost', description: 'Not real', kind: 'group', paths: ['src/ghost.ts'] },
      ],
      edges: [
        { source: 'api', target: 'svc', label: 'calls', relation: 'uses_model' },
        { source: 'svc', target: 'model', label: 'persists', relation: 'imports' },
        { source: 'model', target: 'fake', label: 'imports', relation: 'imports' },
      ],
    }) }] } }],
  }),
})) as never;
const aiDiagram = await buildDiagram(flowGraph, repository);
globalThis.fetch = originalFetch;
if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
else process.env.GEMINI_API_KEY = originalKey;
assert.equal(aiDiagram.source, 'gemini');
assert.equal(aiDiagram.nodes.length, 3);
assert.ok(!aiDiagram.nodes.some((node) => node.id === 'fake'));
assert.equal(aiDiagram.nodes[0]?.tagline, 'Receives HTTP user requests');
assert.equal(aiDiagram.walkthrough?.length, 2);
assert.deepEqual(aiDiagram.walkthrough?.[0]?.nodeIds, ['api']);
assert.match(aiDiagram.mermaid, /User API<br\/>\[users\.ts\]/);
assert.deepEqual(
  aiDiagram.edges.map((edge) => `${edge.source}>${edge.target}:${edge.relation}`).sort(),
  ['api>svc:imports', 'svc>model:uses_model'],
);
assert.deepEqual(aiDiagram.edges.map((edge) => edge.label).sort(), ['calls', 'persists']);
assert.match(aiDiagram.mermaid, /subgraph sg0\["Backend"\]/);
assert.match(aiDiagram.mermaid, /n0 -->\|"calls"\| n1/);
assert.ok(!aiDiagram.mermaid.includes('Ghost'));

// A route importing a model directly still produces a chain.
const directFlowFiles = [
  {
    path: 'src/routes/a.ts',
    language: 'typescript',
    content: "import { User } from '../models/User';\nrouter.get('/a', () => User);",
  },
  { path: 'src/models/User.ts', language: 'typescript', content: 'export class User {}' },
];
const directFlows = analyzeFlows(
  buildGraph(
    repository,
    directFlowFiles,
    directFlowFiles.map((file) => parseFile(file.path, file.content)),
  ).graph,
);
assert.equal(directFlows.length, 1);
assert.deepEqual(directFlows[0]!.steps.map((step) => step.kind), ['route', 'model']);

// Multiple services must all precede models, so arrows never jump backwards.
const multiFiles = [
  {
    path: 'src/routes/all.ts',
    language: 'typescript',
    content: "import '../services/aService';\nimport '../services/bService';\nrouter.get('/all', () => 1);",
  },
  {
    path: 'src/services/aService.ts',
    language: 'typescript',
    content: "import { A } from '../models/A';\nexport const a = A;",
  },
  {
    path: 'src/services/bService.ts',
    language: 'typescript',
    content: "import { B } from '../models/B';\nexport const b = B;",
  },
  { path: 'src/models/A.ts', language: 'typescript', content: 'export class A {}' },
  { path: 'src/models/B.ts', language: 'typescript', content: 'export class B {}' },
];
const multiFlows = analyzeFlows(
  buildGraph(repository, multiFiles, multiFiles.map((file) => parseFile(file.path, file.content))).graph,
);
assert.deepEqual(multiFlows[0]!.steps.map((step) => step.kind), ['route', 'service', 'service', 'model', 'model']);

// Common alias and circular dependencies must resolve and terminate.
assert.deepEqual(resolveImport('src/a.ts', '@/services/user', new Set(['src/services/user.ts'])), {
  kind: 'local',
  path: 'src/services/user.ts',
});
const cycleFiles = [
  { path: 'src/a.ts', language: 'typescript', content: "import './b';" },
  { path: 'src/b.ts', language: 'typescript', content: "import './a';" },
  { path: 'src/c.ts', language: 'typescript', content: "import './b';" },
];
const cycle = buildGraph(
  repository,
  cycleFiles,
  cycleFiles.map((file) => parseFile(file.path, file.content)),
);
const cycleImpact = analyzeImpact(cycle.graph, 'file:src/a.ts');
assert.ok(cycleImpact.direct.some((item) => item.nodeId === 'file:src/b.ts'));
assert.ok(cycleImpact.indirect.some((item) => item.nodeId === 'file:src/c.ts'));

// The limiter ignores spoofed X-Forwarded-For values and stays under GitHub's quota.
const limiterReq = { ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } } as {
  ip: string;
  socket: { remoteAddress: string };
};
const limited: number[] = [];
const limiterRes = {
  status(code: number) { return this; },
  json() { limited.push(429); return this; },
  setHeader() {},
} as never;
let allowed = 0;
for (let index = 0; index < 4; index += 1) {
  limiterReq.ip = `10.0.0.${index}`;
  analysisRateLimit(limiterReq as never, limiterRes, () => { allowed += 1; });
}
assert.equal(allowed, 3);
assert.equal(limited.length, 1);

// Client insights & ARCHITECTURE.md export helpers work deterministically.
const insights = computeRepoInsights({
  diagram: aiDiagram,
  files: [
    { path: 'src/routes/users.ts', language: 'typescript', size: 100, symbolCount: 1, importCount: 1 },
    { path: 'src/services/userService.ts', language: 'typescript', size: 120, symbolCount: 2, importCount: 1 },
  ],
  symbols: [
    { id: 'sym:1', name: 'GET /users', kind: 'api_route', file: 'src/routes/users.ts', location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 20 }, exported: true },
  ],
});
assert.equal(insights.languages[0]?.language, 'typescript');
assert.equal(insights.languages[0]?.percent, 100);
assert.equal(insights.hotspots[0]?.path, 'src/services/userService.ts');
assert.equal(insights.diagramHubs[0]?.node.id, 'svc');
assert.equal(insights.routes.length, 1);
const archMd = buildArchitectureMarkdown(aiDiagram);
assert.match(archMd, /^# demo\/app Architecture/);
assert.match(archMd, /```mermaid/);
assert.match(archMd, /## Guided Walkthrough/);

const adStory = buildBragAdStory({
  summary: {
    id: 'a1',
    repository,
    status: 'complete',
    createdAt: '2026-01-01T00:00:00.000Z',
    stats: { files: 3, symbols: 5, dependencies: 2, externalDependencies: 0, architectureModules: 2 },
    warnings: [],
  },
  diagram: aiDiagram,
  overview: analyzeOverview(flowGraph),
});
assert.equal(adStory.repoName, 'app');
assert.ok(adStory.audience.length > 0);
assert.ok(adStory.problemPoints.length === 3);
assert.equal(adStory.flowSteps.length, 2);

const voiceScript = buildVoiceoverScript({
  summary: {
    id: 'a1',
    repository,
    status: 'complete',
    createdAt: '2026-01-01T00:00:00.000Z',
    stats: { files: 3, symbols: 5, dependencies: 2, externalDependencies: 0, architectureModules: 2 },
    warnings: [],
  },
  diagram: aiDiagram,
  overview: analyzeOverview(flowGraph),
});
assert.match(voiceScript, /Built for .*app/i);

// PR / Commit target parsing
assert.deepEqual(parseDiffTarget('https://github.com/octocat/hello/pull/42', 'demo', 'app'), {
  refType: 'pr',
  owner: 'octocat',
  repo: 'hello',
  ref: '42',
});
assert.deepEqual(parseDiffTarget('https://github.com/octocat/hello/commit/abcdef1234', 'demo', 'app'), {
  refType: 'commit',
  owner: 'octocat',
  repo: 'hello',
  ref: 'abcdef1234',
});
assert.deepEqual(parseDiffTarget('#19', 'demo', 'app'), {
  refType: 'pr',
  owner: 'demo',
  repo: 'app',
  ref: '19',
});

// Evidence-grounded Ask the Codebase static fallback
delete process.env.GEMINI_API_KEY;
const askResult = await answerCodebaseQuestion(
  {
    id: 'a1',
    createdAt: Date.now(),
    isPrivate: false,
    summary: {
      id: 'a1',
      repository,
      status: 'complete',
      createdAt: '2026-01-01T00:00:00.000Z',
      stats: { files: 3, symbols: 5, dependencies: 2, externalDependencies: 0, architectureModules: 2 },
      warnings: [],
    },
    graph: flowGraph,
    overview: analyzeOverview(flowGraph),
    flows,
    diagram: aiDiagram,
    sources: new Map(),
  },
  'Where is the user route handled?',
);
if (originalKey !== undefined) process.env.GEMINI_API_KEY = originalKey;
assert.equal(askResult.source, 'static');
assert.ok(askResult.answer.length > 0);
assert.ok(askResult.citations.some((c) => c.path === 'src/routes/users.ts'));

console.log('analysis self-check: PASS');

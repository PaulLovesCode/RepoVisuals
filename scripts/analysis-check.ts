/** Fast offline self-check for the analysis engine. Run: npm test */
import assert from 'node:assert/strict';
import { analyzeImpact } from '../server/src/algorithms/impactAnalyzer.ts';
import { parseFile } from '../server/src/analyzer/astParser.ts';
import { buildGraph } from '../server/src/analyzer/graphBuilder.ts';
import { resolveImport } from '../server/src/analyzer/dependencyResolver.ts';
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

console.log('analysis self-check: PASS');

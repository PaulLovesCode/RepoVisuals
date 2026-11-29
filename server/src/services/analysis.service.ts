import { randomUUID } from 'node:crypto';
import type {
  AnalysisStats,
  AnalysisSummary,
  AnalyzeResponse,
  RepositoryRef,
} from '../../../shared/graph.types';
import { buildGraph } from '../analyzer/graphBuilder';
import { parseFile } from '../analyzer/astParser';
import { saveAnalysis } from '../store/analysisStore';
import type { InternalFile } from '../types/app.types';
import { isSupportedFile, parseGitHubUrl, validateBranch } from '../utils/validation';
import { buildDiagram } from './diagram.service';
import { fetchRepositoryTree, fetchSupportedFiles, validateToken } from './github.service';
import { fetchReadme } from './readme.service';

const EXCLUDED_TREE_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  'vendor',
  'coverage',
  '.git',
  'out',
  '.venv',
  'venv',
  '__pycache__',
  'target',
]);

const KEY_REPO_FILES =
  /(?:^|\/)(?:package\.json|tsconfig.*\.json|pyproject\.toml|requirements.*\.txt|go\.mod|cargo\.toml|gemfile|pom\.xml|build\.gradle|dockerfile|docker-compose\.ya?ml|makefile|readme(?:\.[a-z]+)?|schema\.prisma|\.env\.example|render\.yaml|vercel\.json|index\.html)$/i;

const OTHER_SOURCE_EXT =
  /\.(?:go|rs|java|kt|rb|php|cs|cpp|c|h|hpp|swift|sql|prisma|graphql|gql|ya?ml|toml|sh|html|css|scss|vue|svelte|astro|md)$/i;

/**
 * Pick a balanced set of repository paths so the diagram sees the whole repo
 * (key manifests/infra, supported source across every top-level folder, and
 * other source files) instead of stopping inside the first alphabetical folder.
 */
function selectDiagramTreePaths(entries: Array<{ path: string; type: string }>, limit = 300): string[] {
  const blobs = entries
    .filter((entry) => {
      if (entry.type !== 'blob') return false;
      const segments = entry.path.replace(/\\/g, '/').toLowerCase().split('/');
      return !segments.some((segment) => EXCLUDED_TREE_DIRS.has(segment));
    })
    .map((entry) => entry.path);

  const selected: string[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    if (seen.has(path) || selected.length >= limit) return;
    seen.add(path);
    selected.push(path);
  };

  for (const path of blobs) {
    if (KEY_REPO_FILES.test(path)) add(path);
    if (selected.length >= 45) break;
  }

  // Round-robin supported source files across top-level folders so no directory crowds out others.
  const roundRobinAdd = (candidates: string[], cap: number) => {
    const byRoot = new Map<string, string[]>();
    for (const path of candidates) {
      if (seen.has(path)) continue;
      const root = path.includes('/') ? path.split('/')[0]! : '.';
      const bucket = byRoot.get(root) ?? [];
      bucket.push(path);
      byRoot.set(root, bucket);
    }
    const buckets = [...byRoot.values()];
    let index = 0;
    while (selected.length < cap && buckets.some((bucket) => index < bucket.length)) {
      for (const bucket of buckets) {
        if (index < bucket.length && selected.length < cap) {
          add(bucket[index]!);
        }
      }
      index += 1;
    }
  };

  roundRobinAdd(blobs.filter((path) => isSupportedFile(path)), Math.min(limit, 240));
  roundRobinAdd(blobs.filter((path) => OTHER_SOURCE_EXT.test(path)), limit);
  return selected;
}

export interface AnalyzeInput {
  url: string;
  branch?: string;
  token?: string;
}

/** Full pipeline: GitHub → files → AST → graph → in-memory store. */
export async function analyzeRepository(input: AnalyzeInput): Promise<AnalyzeResponse> {
  const { owner, name } = parseGitHubUrl(input.url);
  const branch = validateBranch(input.branch);
  if (input.token) await validateToken(input.token);

  const tree = await fetchRepositoryTree(owner, name, branch, input.token);
  const [fetched, readme] = await Promise.all([
    fetchSupportedFiles(owner, name, tree.ref, tree.entries, input.token),
    fetchReadme(owner, name, tree.ref, input.token),
  ]);

  const warnings = [...fetched.warnings];
  if (tree.truncated) {
    warnings.push(
      tree.incompleteReason ??
        'GitHub returned a truncated tree, so only part of the repository was analyzed.',
    );
  }
  if (fetched.files.length === 0) {
    warnings.push('No supported JavaScript/TypeScript source files were found in this repository.');
  }

  const files: InternalFile[] = fetched.files;
  const parsed = files.map((file) => parseFile(file.path, file.content));

  const repository: RepositoryRef = {
    owner,
    name,
    branch: tree.ref,
    url: `https://github.com/${owner}/${name}`,
    isPrivate: tree.isPrivate,
  };
  const built = buildGraph(repository, files, parsed);
  warnings.push(...built.warnings);

  const treePaths = selectDiagramTreePaths(tree.entries, 300);
  const diagram = await buildDiagram(built.graph, repository, treePaths, readme ?? '');
  if (diagram.source === 'static' && process.env.GEMINI_API_KEY?.trim()) {
    warnings.push('AI overview was unavailable; the flowchart was built from static evidence instead.');
  }

  const stats: AnalysisStats = {
    files: built.files.length,
    symbols: built.symbols.length,
    dependencies: built.graph.edges.filter((edge) =>
      edge.relation === 'imports' || edge.relation === 'calls' || edge.relation === 'uses_model',
    ).length,
    externalDependencies: built.graph.nodes.filter((node) => node.type === 'external_dependency').length,
    architectureModules: built.graph.nodes.filter((node) => node.type === 'module').length,
  };

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const summary: AnalysisSummary = {
    id,
    repository,
    status: 'complete',
    createdAt,
    stats,
    warnings,
  };

  saveAnalysis({
    id,
    summary,
    graph: built.graph,
    diagram,
    files: new Map(files.map((file) => [file.path, file])),
    symbols: built.symbols,
    createdAt,
  });

  return { id, summary, graph: built.graph, diagram };
}

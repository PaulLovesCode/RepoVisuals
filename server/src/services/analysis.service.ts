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
import { parseGitHubUrl, validateBranch } from '../utils/validation';
import { buildDiagram } from './diagram.service';
import { fetchRepositoryTree, fetchSupportedFiles, validateToken } from './github.service';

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
  const fetched = await fetchSupportedFiles(
    owner,
    name,
    tree.ref,
    tree.entries,
    input.token,
  );

  const warnings = [...fetched.warnings];
  if (tree.truncated) {
    warnings.push('GitHub returned a truncated tree, so only part of the repository was analyzed.');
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

  const treePaths = tree.entries
    .filter((entry) => entry.type === 'blob')
    .map((entry) => entry.path)
    .slice(0, 300);
  const diagram = await buildDiagram(built.graph, repository, treePaths);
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

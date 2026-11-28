import { Router } from 'express';
import type {
  AnalyzeResponse,
  ApiFlow,
  ArchitectureOverview,
  FileRecord,
  SourceFile,
} from '../../../shared/graph.types';
import { analyzeFlows } from '../algorithms/flowAnalyzer';
import { analyzeOverview } from '../algorithms/overviewAnalyzer';
import { asyncHandler } from '../middleware/errorHandler';
import { deleteAnalysis, getAnalysis } from '../store/analysisStore';
import type { StoredAnalysis } from '../types/app.types';
import { assertSafeRepoPath } from '../utils/validation';
import { badRequest, notFound } from '../types/app.types';

export const graphRouter = Router();

function requireAnalysis(id: string): StoredAnalysis {
  const analysis = getAnalysis(id);
  if (!analysis) throw notFound(`Analysis "${id}" was not found. Analyze a repository first.`);
  return analysis;
}

function fileRecords(analysis: StoredAnalysis): FileRecord[] {
  return analysis.graph.nodes
    .filter((node) => node.type === 'file' && node.path)
    .map((node) => {
      const path = node.path!;
      return {
        path,
        language: node.language ?? 'unknown',
        size: Buffer.byteLength(analysis.files.get(path)?.content ?? '', 'utf8'),
        symbolCount: analysis.symbols.filter((symbol) => symbol.file === path).length,
        importCount: analysis.graph.edges.filter(
          (edge) => edge.relation === 'imports' && edge.source === node.id,
        ).length,
        category: node.category,
      };
    });
}

graphRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const analysis = requireAnalysis(req.params.id);
    const response: AnalyzeResponse = {
      id: analysis.id,
      summary: analysis.summary,
      graph: analysis.graph,
      diagram: analysis.diagram,
    };
    res.json(response);
  }),
);

graphRouter.get(
  '/:id/graph',
  asyncHandler(async (req, res) => {
    res.json(requireAnalysis(req.params.id).graph);
  }),
);

graphRouter.get(
  '/:id/files',
  asyncHandler(async (req, res) => {
    res.json(fileRecords(requireAnalysis(req.params.id)));
  }),
);

graphRouter.get(
  '/:id/symbols',
  asyncHandler(async (req, res) => {
    res.json(requireAnalysis(req.params.id).symbols);
  }),
);

graphRouter.get(
  '/:id/overview',
  asyncHandler(async (req, res) => {
    const overview: ArchitectureOverview = analyzeOverview(requireAnalysis(req.params.id).graph);
    res.json(overview);
  }),
);

graphRouter.get(
  '/:id/diagram',
  asyncHandler(async (req, res) => {
    res.json(requireAnalysis(req.params.id).diagram);
  }),
);

graphRouter.get(
  '/:id/flows',
  asyncHandler(async (req, res) => {
    const flows: ApiFlow[] = analyzeFlows(requireAnalysis(req.params.id).graph);
    res.json(flows);
  }),
);

graphRouter.get(
  '/:id/source',
  asyncHandler(async (req, res) => {
    const rawPath = req.query.path;
    if (typeof rawPath !== 'string') {
      throw badRequest('A repository-relative file path is required: ?path=src/index.ts');
    }
    assertSafeRepoPath(rawPath);

    const analysis = requireAnalysis(req.params.id);
    const file = analysis.files.get(rawPath.trim());
    if (!file) {
      throw notFound(`File "${rawPath}" was not analyzed in this repository.`);
    }

    const source: SourceFile = {
      path: file.path,
      content: file.content,
      language: file.language,
      symbols: analysis.symbols.filter((symbol) => symbol.file === file.path),
    };

    const requestedSymbol = req.query.symbol;
    if (typeof requestedSymbol === 'string' && requestedSymbol) {
      const symbol = analysis.symbols.find(
        (item) => item.id === requestedSymbol || (item.name === requestedSymbol && item.file === file.path),
      );
      if (!symbol || symbol.file !== file.path) {
        throw notFound(`Symbol "${requestedSymbol}" was not found in ${file.path}.`);
      }
      source.selection = symbol.location;
    }

    res.json(source);
  }),
);

graphRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    deleteAnalysis(req.params.id);
    res.json({ success: true });
  }),
);

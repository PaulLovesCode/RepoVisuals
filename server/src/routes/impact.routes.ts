import { Router } from 'express';
import { analyzeImpact } from '../algorithms/impactAnalyzer';
import { asyncHandler } from '../middleware/errorHandler';
import { getAnalysis } from '../store/analysisStore';
import { badRequest, notFound } from '../types/app.types';

export const impactRouter = Router({ mergeParams: true });

const handleImpact = asyncHandler(async (req, res) => {
  const analysis = getAnalysis(req.params.id);
  if (!analysis) throw notFound(`Analysis "${req.params.id}" was not found.`);

  let nodeId = req.params.nodeId;
  try {
    nodeId = decodeURIComponent(nodeId);
  } catch {
    throw badRequest('The node id is not valid URL encoding.');
  }

  let maxDepth = 4;
  const rawDepth = req.query.depth;
  if (rawDepth !== undefined) {
    if (typeof rawDepth !== 'string' || !/^\d+$/.test(rawDepth) || Number(rawDepth) < 1) {
      throw badRequest('depth must be a positive integer.');
    }
    maxDepth = Number(rawDepth);
  }

  res.json(analyzeImpact(analysis.graph, nodeId, maxDepth));
});

impactRouter.get('/:nodeId/impact', handleImpact);
// Also accept the shorter documented form /api/analysis/:id/impact/:nodeId.
impactRouter.get('/:nodeId', handleImpact);

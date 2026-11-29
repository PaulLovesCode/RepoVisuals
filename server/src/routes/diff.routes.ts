import { Router } from 'express';
import type { Request } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { analyzeDiffBlastRadius } from '../services/diffImpact.service';
import { getAnalysis } from '../store/analysisStore';
import { badRequest, notFound } from '../types/app.types';

export const diffRouter = Router();

function bearerToken(req: Request): string | undefined {
  const header = req.header('authorization');
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || undefined;
}

diffRouter.post(
  '/:id/diff-impact',
  asyncHandler(async (req, res) => {
    const analysis = getAnalysis(req.params.id);
    if (!analysis) {
      throw notFound(`Analysis "${req.params.id}" was not found.`);
    }

    const body = req.body as { target?: unknown } | undefined;
    if (!body || typeof body.target !== 'string' || !body.target.trim()) {
      throw badRequest('target is required and must be a non-empty string.');
    }

    const token = bearerToken(req);
    const result = await analyzeDiffBlastRadius(analysis, body.target, token);
    res.json(result);
  }),
);

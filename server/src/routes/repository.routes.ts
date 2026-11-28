import { Router } from 'express';
import type { Request } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { analyzeRepository } from '../services/analysis.service';
import { validateToken } from '../services/github.service';
import { badRequest, unauthorized } from '../types/app.types';

export const repositoryRouter = Router();

function bearerToken(req: Request): string | undefined {
  const header = req.header('authorization');
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || undefined;
}

function readBody(req: Request): { url: string; branch?: string } {
  const body = req.body as { repositoryUrl?: unknown; branch?: unknown } | undefined;
  if (!body || typeof body.repositoryUrl !== 'string' || !body.repositoryUrl.trim()) {
    throw badRequest('repositoryUrl is required and must be a non-empty string.');
  }
  if (body.branch !== undefined && typeof body.branch !== 'string') {
    throw badRequest('branch must be a string when provided.');
  }
  return {
    url: body.repositoryUrl.trim(),
    branch: typeof body.branch === 'string' ? body.branch : undefined,
  };
}

repositoryRouter.post(
  '/analyze',
  asyncHandler(async (req, res) => {
    const input = readBody(req);
    res.json(await analyzeRepository(input));
  }),
);

repositoryRouter.post(
  '/private/analyze',
  asyncHandler(async (req, res) => {
    const token = bearerToken(req);
    if (!token) {
      throw unauthorized('A GitHub token is required. Send Authorization: Bearer <token>.');
    }
    // Check the token before any repository work and never store or log it.
    await validateToken(token);
    const input = readBody(req);
    res.json(await analyzeRepository({ ...input, token }));
  }),
);

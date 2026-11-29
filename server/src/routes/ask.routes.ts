import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { answerCodebaseQuestion } from '../services/ask.service';
import { getAnalysis } from '../store/analysisStore';
import { notFound } from '../types/app.types';

export const askRouter = Router();

askRouter.post(
  '/:id/ask',
  asyncHandler(async (req, res) => {
    const analysis = getAnalysis(req.params.id);
    if (!analysis) {
      throw notFound(`Analysis "${req.params.id}" was not found. Analyze a repository first.`);
    }

    const body = req.body as { question?: unknown } | undefined;
    const question = typeof body?.question === 'string' ? body.question : '';
    const response = await answerCodebaseQuestion(analysis, question);
    res.json(response);
  }),
);

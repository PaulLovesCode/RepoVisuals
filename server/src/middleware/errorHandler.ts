import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ApiError } from '../../../shared/graph.types';
import { AppError, notFound } from '../types/app.types';

/** Run an async route handler and forward rejected promises to Express. */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** Final error middleware. Never logs tokens or request bodies. */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  let response: ApiError;

  if (error instanceof AppError) {
    response = {
      error: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
    res.status(error.status).json(response);
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'The request body is not valid JSON.' });
    return;
  }

  // Deliberately log no error details: bodies and headers may contain secrets.
  console.error('[error] Unhandled server error during', req.method, req.path);
  res.status(500).json({ error: 'INTERNAL', message: 'An unexpected server error occurred.' });
}

/** Fallback for unknown API routes. */
export const notFoundHandler: RequestHandler = (req, res) => {
  const error = notFound(`No endpoint at ${req.method} ${req.path}.`);
  res.status(error.status).json({ error: error.code, message: error.message });
};

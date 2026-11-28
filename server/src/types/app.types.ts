import type {
  AnalysisGraph,
  AnalysisSummary,
  RepoDiagram,
  SymbolRecord,
} from '../../../shared/graph.types';

/** Internal application error codes used in the shared API error envelope. */
export type AppErrorCode =
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL';

const DEFAULT_STATUS: Record<AppErrorCode, number> = {
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  UNAUTHORIZED: 401,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  INTERNAL: 500,
};

/** An error that is safe to send to the client. */
export class AppError extends Error {
  readonly status: number;
  readonly code: AppErrorCode;
  readonly details?: string[];

  constructor(message: string, code: AppErrorCode, details?: string[], status?: number) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
    this.status = status ?? DEFAULT_STATUS[code];
  }
}

export function badRequest(message: string, details?: string[]): AppError {
  return new AppError(message, 'BAD_REQUEST', details);
}

export function notFound(message: string, details?: string[]): AppError {
  return new AppError(message, 'NOT_FOUND', details);
}

export function unauthorized(message: string, details?: string[]): AppError {
  return new AppError(message, 'UNAUTHORIZED', details);
}

export function rateLimited(message: string, details?: string[]): AppError {
  return new AppError(message, 'RATE_LIMITED', details);
}

export function upstreamError(message: string, details?: string[]): AppError {
  return new AppError(message, 'UPSTREAM_ERROR', details);
}

export function internalError(message: string, details?: string[]): AppError {
  return new AppError(message, 'INTERNAL', details);
}

/** A source file as fetched from GitHub, kept only in memory. */
export interface InternalFile {
  path: string;
  content: string;
  language: string;
}

/** Everything we keep for one analysis. Never store tokens here. */
export interface StoredAnalysis {
  id: string;
  summary: AnalysisSummary;
  graph: AnalysisGraph;
  diagram: RepoDiagram;
  files: Map<string, InternalFile>;
  symbols: SymbolRecord[];
  createdAt: string;
}

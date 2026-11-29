import type {
  AnalysisGraph,
  AnalyzeResponse,
  ApiFlow,
  ArchitectureOverview,
  AskCodebaseResponse,
  DiffBlastRadiusResult,
  FileRecord,
  ImpactResult,
  SourceFile,
  SymbolRecord,
} from '../types';

// Relative paths work with the Vite dev proxy; VITE_API_URL points at Render in production.
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/**
 * Reads the server error envelope and returns an Error safe to display.
 * The private-repo token is only ever sent as a header; it is never part of
 * a URL, a stored value, or an error message.
 */
export async function parseApiError(response: Response): Promise<Error> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // Non-JSON error responses still get a readable fallback below.
  }

  const envelope = (body && typeof body === 'object' ? body : {}) as {
    error?: unknown;
    message?: unknown;
    details?: unknown;
  };
  const fallback = response.statusText
    ? `Request failed (${response.status} ${response.statusText})`
    : `Request failed (${response.status})`;
  const message =
    (typeof envelope.message === 'string' && envelope.message.trim()) ||
    (typeof envelope.error === 'string' && envelope.error.trim()) ||
    fallback;
  const details = Array.isArray(envelope.details)
    ? envelope.details.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  return new Error(details.length ? `${message} — ${details.join('; ')}` : message);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new Error('Cannot reach the RepoVision API. Confirm the server is running.');
  }
  if (!response.ok) throw await parseApiError(response);
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined as T;
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error('The server returned an unreadable response.');
  }
}

function jsonInit(method: 'POST', body: object, headers?: Record<string, string>): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

export function analyzeRepository(url: string, branch?: string): Promise<AnalyzeResponse> {
  return apiFetch<AnalyzeResponse>(
    '/api/repositories/analyze',
    jsonInit('POST', { repositoryUrl: url, branch }),
  );
}

export function analyzePrivateRepository(
  url: string,
  token: string,
  branch?: string,
): Promise<AnalyzeResponse> {
  return apiFetch<AnalyzeResponse>(
    '/api/repositories/private/analyze',
    jsonInit('POST', { repositoryUrl: url, branch }, { Authorization: `Bearer ${token}` }),
  );
}

export function getAnalysisRecord(id: string): Promise<AnalyzeResponse> {
  return apiFetch<AnalyzeResponse>(`/api/analysis/${encodeURIComponent(id)}`);
}

export function getGraph(id: string): Promise<AnalysisGraph> {
  return apiFetch<AnalysisGraph>(`/api/analysis/${encodeURIComponent(id)}/graph`);
}

export function getFiles(id: string): Promise<FileRecord[]> {
  return apiFetch<FileRecord[]>(`/api/analysis/${encodeURIComponent(id)}/files`);
}

export function getSymbols(id: string): Promise<SymbolRecord[]> {
  return apiFetch<SymbolRecord[]>(`/api/analysis/${encodeURIComponent(id)}/symbols`);
}

export function getSource(id: string, path: string, symbol?: string): Promise<SourceFile> {
  const params = new URLSearchParams({ path });
  if (symbol) params.set('symbol', symbol);
  return apiFetch<SourceFile>(`/api/analysis/${encodeURIComponent(id)}/source?${params.toString()}`);
}

export function getImpact(id: string, nodeId: string, depth?: number): Promise<ImpactResult> {
  const params = new URLSearchParams();
  if (depth !== undefined) params.set('depth', String(depth));
  const query = params.toString();
  const base = `/api/analysis/${encodeURIComponent(id)}/impact/${encodeURIComponent(nodeId)}`;
  return apiFetch<ImpactResult>(query ? `${base}?${query}` : base);
}

export function getOverview(id: string): Promise<ArchitectureOverview> {
  return apiFetch<ArchitectureOverview>(`/api/analysis/${encodeURIComponent(id)}/overview`);
}

export function getFlows(id: string): Promise<ApiFlow[]> {
  return apiFetch<ApiFlow[]>(`/api/analysis/${encodeURIComponent(id)}/flows`);
}

export function postDiffImpact(
  id: string,
  target: string,
  token?: string,
): Promise<DiffBlastRadiusResult> {
  const trimmedToken = token?.trim();
  const headers = trimmedToken ? { Authorization: `Bearer ${trimmedToken}` } : undefined;
  return apiFetch<DiffBlastRadiusResult>(
    `/api/analysis/${encodeURIComponent(id)}/diff-impact`,
    jsonInit('POST', { target }, headers),
  );
}

export function askCodebase(id: string, question: string): Promise<AskCodebaseResponse> {
  return apiFetch<AskCodebaseResponse>(
    `/api/analysis/${encodeURIComponent(id)}/ask`,
    jsonInit('POST', { question }),
  );
}

export function deleteAnalysis(id: string): Promise<void> {
  return apiFetch<void>(`/api/analysis/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

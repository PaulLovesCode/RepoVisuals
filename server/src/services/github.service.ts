import {
  AppError,
  notFound,
  rateLimited,
  unauthorized,
  upstreamError,
} from '../types/app.types';
import type { InternalFile } from '../types/app.types';
import { isSupportedFile, languageForPath, validateBranch } from '../utils/validation';

export const GITHUB_API = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';
export const MAX_FILE_BYTES = 200_000;
export const MAX_FILES = 300;
export const MAX_TOTAL_BYTES = 6_000_000;
export const FETCH_CONCURRENCY = 6;

export interface FetchLimits {
  maxFiles: number;
  maxTotalBytes: number;
  maxFileBytes: number;
  concurrency: number;
}

export const DEFAULT_FETCH_LIMITS: FetchLimits = {
  maxFiles: MAX_FILES,
  maxTotalBytes: MAX_TOTAL_BYTES,
  maxFileBytes: MAX_FILE_BYTES,
  concurrency: FETCH_CONCURRENCY,
};

export interface TreeEntry {
  path: string;
  size?: number;
  type: string;
}

export interface RepositoryTree {
  ref: string;
  isPrivate: boolean;
  entries: TreeEntry[];
  truncated: boolean;
}

interface RequestOptions {
  accept?: string;
  notFoundMessage?: string;
}

// shortcut: public files use the raw host so the 60/hour unauthenticated API limit
// only applies to metadata/tree calls; private files must use the authenticated API.
async function githubRequest(
  path: string,
  token?: string,
  options: RequestOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: options.accept ?? 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': 'RepoVision',
  };
  // The token only ever travels in a header, never in a URL or an error message.
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${GITHUB_API}${path}`, { headers });
  } catch {
    throw upstreamError('Could not reach GitHub. Check your network connection and try again.');
  }

  if (response.ok) return response;
  return handleGitHubError(response, options.notFoundMessage);
}

async function handleGitHubError(response: Response, notFoundMessage?: string): Promise<never> {
  const status = response.status;
  const remaining = response.headers.get('x-ratelimit-remaining');
  let detail = '';
  try {
    const body = (await response.json()) as { message?: string };
    if (typeof body.message === 'string') detail = body.message;
  } catch {
    // Some GitHub errors are not JSON; the status code is still enough.
  }

  if (status === 401) {
    throw unauthorized('GitHub rejected the authorization. Check your token or use the public path.');
  }
  if (status === 403 || status === 429 || remaining === '0') {
    if (status !== 403 || remaining === '0' || /rate limit/i.test(detail)) {
      throw rateLimited('GitHub API rate limit reached. Try again later or supply a token.');
    }
    throw unauthorized(detail ? `GitHub denied access: ${detail}` : 'GitHub denied access to this resource.');
  }
  if (status === 404) {
    throw notFound(notFoundMessage ?? 'The requested GitHub resource was not found.');
  }
  throw upstreamError(`GitHub request failed with status ${status}.`, detail ? [detail] : undefined);
}

/** Get the repository metadata, resolved branch ref and its recursive file tree. */
export async function fetchRepositoryTree(
  owner: string,
  name: string,
  branch?: string,
  token?: string,
): Promise<RepositoryTree> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const repoResponse = await githubRequest(repoPath, token, {
    notFoundMessage: `Repository "${owner}/${name}" was not found or is not accessible.`,
  });
  const metadata = (await repoResponse.json()) as { default_branch?: string; private?: boolean };

  const ref = validateBranch(branch) ?? metadata.default_branch ?? 'main';
  const branchResponse = await githubRequest(`${repoPath}/branches/${encodeURIComponent(ref)}`, token, {
    notFoundMessage: `Branch "${ref}" was not found in ${owner}/${name}.`,
  });
  const branchData = (await branchResponse.json()) as { commit?: { sha?: string } };
  const sha = branchData.commit?.sha;
  if (!sha) {
    throw upstreamError(`GitHub did not return a commit SHA for branch "${ref}".`);
  }

  const treeResponse = await githubRequest(
    `${repoPath}/git/trees/${encodeURIComponent(sha)}?recursive=1`,
    token,
    { notFoundMessage: `Could not read the file tree of ${owner}/${name}.` },
  );
  const treeData = (await treeResponse.json()) as { tree?: TreeEntry[]; truncated?: boolean };

  return {
    ref,
    isPrivate: Boolean(metadata.private),
    entries: (treeData.tree ?? []).map((entry) => ({
      path: entry.path,
      size: entry.size,
      type: entry.type,
    })),
    truncated: Boolean(treeData.truncated),
  };
}

/** Decode either a raw response or GitHub's base64 fallback. */
function decodeContent(raw: string): string {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith('{')) return raw;
  try {
    const data = JSON.parse(raw) as { content?: string; encoding?: string };
    if (typeof data.content === 'string') {
      return data.encoding === 'base64'
        ? Buffer.from(data.content, 'base64').toString('utf8')
        : data.content;
    }
  } catch {
    // A source file may legitimately start with "{".
  }
  return raw;
}

async function fetchFile(
  owner: string,
  name: string,
  ref: string,
  entry: TreeEntry,
  token?: string,
): Promise<InternalFile> {
  const encodedPath = entry.path.split('/').map(encodeURIComponent).join('/');
  if (!token) {
    const url =
      `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}` +
      `/${encodeURIComponent(ref)}/${encodedPath}`;
    let response: Response;
    try {
      response = await fetch(url, { headers: { 'User-Agent': 'RepoVision' } });
    } catch {
      throw upstreamError(`Could not fetch ${entry.path}. Check your network connection.`);
    }
    if (!response.ok) {
      throw upstreamError(`Could not fetch ${entry.path} (HTTP ${response.status}).`);
    }
    return {
      path: entry.path,
      content: decodeContent(await response.text()),
      language: languageForPath(entry.path),
    };
  }
  const requestPath =
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodedPath}` +
    `?ref=${encodeURIComponent(ref)}`;
  const response = await githubRequest(requestPath, token, {
    accept: 'application/vnd.github.raw+json',
    notFoundMessage: `File ${entry.path} was not found.`,
  });
  return {
    path: entry.path,
    content: decodeContent(await response.text()),
    language: languageForPath(entry.path),
  };
}

function isFatalFetchError(error: unknown): boolean {
  return (
    error instanceof AppError &&
    (error.code === 'RATE_LIMITED' || error.code === 'UNAUTHORIZED')
  );
}

/** Fetch supported files in small batches. Individual file failures become warnings. */
export async function fetchSupportedFiles(
  owner: string,
  name: string,
  ref: string,
  entries: TreeEntry[],
  token?: string,
  limits: Partial<FetchLimits> = {},
): Promise<{ files: InternalFile[]; warnings: string[] }> {
  const config = { ...DEFAULT_FETCH_LIMITS, ...limits };
  const warnings: string[] = [];
  const selected: TreeEntry[] = [];
  let oversized = 0;
  let expectedBytes = 0;
  let hitLimit = false;

  for (const entry of entries) {
    if (entry.type !== 'blob' || !isSupportedFile(entry.path)) continue;
    if ((entry.size ?? 0) > config.maxFileBytes) {
      oversized += 1;
      continue;
    }
    if (
      selected.length >= config.maxFiles ||
      expectedBytes + (entry.size ?? 0) > config.maxTotalBytes
    ) {
      hitLimit = true;
      continue;
    }
    selected.push(entry);
    expectedBytes += entry.size ?? 0;
  }

  if (oversized > 0) {
    warnings.push(`Skipped ${oversized} file(s) larger than ${config.maxFileBytes} bytes.`);
  }
  if (hitLimit) {
    warnings.push(
      `Stopped selecting files at the analysis limit (${config.maxFiles} files / ${config.maxTotalBytes} bytes).`,
    );
  }

  const files: InternalFile[] = [];
  let fetchedBytes = 0;
  for (let index = 0; index < selected.length; index += config.concurrency) {
    const batch = selected.slice(index, index + config.concurrency);
    const results = await Promise.allSettled(
      batch.map((entry) => fetchFile(owner, name, ref, entry, token)),
    );

    for (let position = 0; position < results.length; position += 1) {
      const result = results[position]!;
      const entry = batch[position]!;
      if (result.status === 'fulfilled') {
        const size = Buffer.byteLength(result.value.content, 'utf8');
        if (fetchedBytes + size > config.maxTotalBytes) {
          warnings.push(`Stopped fetching files at the ${config.maxTotalBytes} byte limit.`);
          return { files, warnings };
        }
        fetchedBytes += size;
        files.push(result.value);
      } else if (isFatalFetchError(result.reason)) {
        throw result.reason;
      } else {
        const message = result.reason instanceof Error ? result.reason.message : 'unknown error';
        warnings.push(`Skipped ${entry.path}: ${message}`);
      }
    }
  }

  return { files, warnings };
}

/** Verify a private-repository token before doing any other work. */
export async function validateToken(token: string): Promise<void> {
  if (!token) {
    throw unauthorized('A GitHub token is required. Send Authorization: Bearer <token>.');
  }
  try {
    await githubRequest('/user', token);
  } catch (error) {
    if (error instanceof AppError && error.code === 'UNAUTHORIZED') {
      throw unauthorized('The GitHub token is invalid or expired. Check your fine-grained token and try again.');
    }
    throw error;
  }
}

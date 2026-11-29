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
export const FETCH_CONCURRENCY = 4;
const FILE_FETCH_RETRIES = 2;
export const MAX_TREE_REQUESTS = 250;
const TREE_CONCURRENCY = 8;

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

interface RawTreeEntry extends TreeEntry {
  sha?: string;
}

interface TreeResponse {
  entries: RawTreeEntry[];
  truncated: boolean;
}

export interface RepositoryTree {
  ref: string;
  isPrivate: boolean;
  entries: TreeEntry[];
  truncated: boolean;
  /** Set when enumeration stopped early (budget or upstream error). */
  incompleteReason?: string;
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

function isFatalFetchError(error: unknown): boolean {
  return (
    error instanceof AppError &&
    (error.code === 'RATE_LIMITED' || error.code === 'UNAUTHORIZED')
  );
}

async function fetchTree(
  repoPath: string,
  sha: string,
  token: string | undefined,
  recursive: boolean,
): Promise<TreeResponse> {
  const query = recursive ? '?recursive=1' : '';
  const response = await githubRequest(`${repoPath}/git/trees/${encodeURIComponent(sha)}${query}`, token, {
    notFoundMessage: 'Could not read the file tree.',
  });
  const data = (await response.json()) as { tree?: RawTreeEntry[]; truncated?: boolean };
  return { entries: data.tree ?? [], truncated: Boolean(data.truncated) };
}

function finishEntries(entries: TreeEntry[]): TreeEntry[] {
  const seen = new Set<string>();
  return entries
    .filter((entry) => {
      if (seen.has(entry.path)) return false;
      seen.add(entry.path);
      return true;
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * GitHub caps a single recursive tree response (~100k entries / 7 MB) for huge
 * repositories such as the Linux kernel. The returned list is alphabetical, so
 * every directory after the cut-off point silently disappears. Directories that
 * came back in full are reused; only the uncovered ones are read again, one
 * subtree at a time. A subtree that is itself truncated is expanded by walking
 * its children. This keeps the extra API calls small (tens, not thousands) while
 * still finding source files that the truncated response omitted.
 */
async function enumerateTruncatedTree(
  repoPath: string,
  rootSha: string,
  partial: TreeResponse,
  token?: string,
): Promise<{ entries: TreeEntry[]; complete: boolean; reason?: string }> {
  const entries: TreeEntry[] = partial.entries.map((entry) => ({
    path: entry.path,
    size: entry.size,
    type: entry.type,
  }));

  const knownDirs = new Map<string, string>();
  for (const entry of partial.entries) {
    if (entry.type === 'tree' && entry.sha) knownDirs.set(entry.path, entry.sha);
  }
  const lastPath = partial.entries.at(-1)?.path ?? '';
  const isBoundary = (path: string) =>
    Boolean(lastPath) && (lastPath === path || lastPath.startsWith(`${path}/`));
  const needsEnumeration = (path: string) => !knownDirs.has(path) || isBoundary(path);

  const queue: Array<{ sha: string; prefix: string }> = [];
  let requests = 1; // the recursive call that produced `partial`
  let reason: string | undefined;

  try {
    const root = await fetchTree(repoPath, rootSha, token, false);
    requests += 1;
    for (const entry of root.entries) {
      if (entry.type === 'blob') {
        entries.push({ path: entry.path, size: entry.size, type: entry.type });
      } else if (entry.type === 'tree' && entry.sha && needsEnumeration(entry.path)) {
        queue.push({ sha: entry.sha, prefix: entry.path });
      }
    }
  } catch (error) {
    if (isFatalFetchError(error)) throw error;
    return {
      entries: finishEntries(entries),
      complete: false,
      reason: 'Could not re-read the repository tree; analysis used the available paths.',
    };
  }

  const expanded = new Set<string>();
  while (queue.length > 0 && !reason) {
    if (requests + Math.min(queue.length, TREE_CONCURRENCY) > MAX_TREE_REQUESTS) {
      reason = `Stopped after ${MAX_TREE_REQUESTS} tree requests while enumerating this repository.`;
      break;
    }

    const batch = queue.splice(0, TREE_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (node) => {
        requests += 1;
        return { node, tree: await fetchTree(repoPath, node.sha, token, true) };
      }),
    );

    for (const result of results) {
      if (result.status === 'rejected') {
        if (isFatalFetchError(result.reason)) throw result.reason;
        reason = 'Could not read every directory; analysis used the available paths.';
        continue;
      }

      const { node, tree } = result.value;
      if (expanded.has(node.prefix)) continue;
      expanded.add(node.prefix);

      if (!tree.truncated) {
        for (const entry of tree.entries) {
          entries.push({
            path: node.prefix ? `${node.prefix}/${entry.path}` : entry.path,
            size: entry.size,
            type: entry.type,
          });
        }
        continue;
      }

      // A very large subtree is also truncated: expand one level and retry its children.
      try {
        requests += 1;
        const children = await fetchTree(repoPath, node.sha, token, false);
        for (const entry of children.entries) {
          const path = node.prefix ? `${node.prefix}/${entry.path}` : entry.path;
          if (entry.type === 'tree' && entry.sha && needsEnumeration(path)) {
            queue.push({ sha: entry.sha, prefix: path });
          } else if (entry.type === 'blob') {
            entries.push({ path, size: entry.size, type: entry.type });
          }
        }
      } catch (error) {
        if (isFatalFetchError(error)) throw error;
        reason = 'Could not read every directory; analysis used the available paths.';
      }
    }
  }

  return { entries: finishEntries(entries), complete: !reason, reason };
}

/** Get the repository metadata, resolved branch ref and its complete file tree. */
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

  const partial = await fetchTree(repoPath, sha, token, true);
  let tree: { entries: TreeEntry[]; truncated: boolean; reason?: string } = {
    entries: partial.entries.map((entry) => ({
      path: entry.path,
      size: entry.size,
      type: entry.type,
    })),
    truncated: partial.truncated,
  };

  if (partial.truncated) {
    const expanded = await enumerateTruncatedTree(repoPath, sha, partial, token);
    tree = {
      entries: expanded.entries,
      truncated: !expanded.complete,
      reason: expanded.reason,
    };
  }

  return {
    ref,
    isPrivate: Boolean(metadata.private),
    entries: tree.entries,
    truncated: tree.truncated,
    incompleteReason: tree.reason,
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchFile(
  owner: string,
  name: string,
  ref: string,
  entry: TreeEntry,
  token?: string,
): Promise<InternalFile> {
  const encodedPath = entry.path.split('/').map(encodeURIComponent).join('/');
  const request = (): Promise<Response> => {
    if (!token) {
      const url =
        `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}` +
        `/${encodeURIComponent(ref)}/${encodedPath}`;
      return fetch(url, { headers: { 'User-Agent': 'RepoVision' } });
    }
    const requestPath =
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodedPath}` +
      `?ref=${encodeURIComponent(ref)}`;
    return githubRequest(requestPath, token, {
      accept: 'application/vnd.github.raw+json',
      notFoundMessage: `File ${entry.path} was not found.`,
    });
  };

  // The raw host throttles bursts (429) and occasionally fails with 5xx. Retry a
  // few times with backoff instead of dropping the file from the analysis.
  let response: Response | undefined;
  for (let attempt = 0; attempt <= FILE_FETCH_RETRIES; attempt += 1) {
    try {
      response = await request();
    } catch (error) {
      if (attempt === FILE_FETCH_RETRIES || isFatalFetchError(error)) throw error;
      await sleep(300 * 2 ** attempt);
      continue;
    }
    if (response.ok || (response.status !== 429 && response.status < 500)) break;
    if (attempt === FILE_FETCH_RETRIES) break;
    await sleep(300 * 2 ** attempt);
  }

  if (!response) {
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
  const failures: string[] = [];
  let fetchedBytes = 0;
  for (let index = 0; index < selected.length; index += config.concurrency) {
    const batch = selected.slice(index, index + config.concurrency);
    const results = await Promise.allSettled(
      batch.map((entry) => fetchFile(owner, name, ref, entry, token)),
    );

    for (let position = 0; position < results.length; position += 1) {
      const result = results[position]!;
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
        failures.push(result.reason instanceof Error ? result.reason.message : 'unknown error');
      }
    }
  }

  // One summary line per failure class keeps the UI readable for large repos.
  const throttled = failures.filter((message) => /HTTP 429|rate.limit/i.test(message)).length;
  const other = failures.length - throttled;
  if (throttled > 0) {
    warnings.push(
      `Skipped ${throttled} file(s) because GitHub rate-limited downloads. Try again later or supply a token.`,
    );
  }
  if (other > 0) {
    warnings.push(`Skipped ${other} file(s) because their contents could not be fetched.`);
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

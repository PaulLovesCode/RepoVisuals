import type {
  ContributorSummary,
  DiffBlastRadiusResult,
  DiffChangedFile,
} from '../../../shared/graph.types';
import { analyzeImpact } from '../algorithms/impactAnalyzer';
import {
  badRequest,
  notFound,
  rateLimited,
  unauthorized,
  upstreamError,
} from '../types/app.types';
import type { StoredAnalysis } from '../types/app.types';
import { GITHUB_API, GITHUB_API_VERSION } from './github.service';

export interface ParsedDiffTarget {
  refType: 'pr' | 'commit';
  owner: string;
  repo: string;
  ref: string;
}

interface GitHubUser {
  login?: string;
  avatar_url?: string;
}

interface GitHubPullResponse {
  title?: string;
  html_url?: string;
  user?: GitHubUser | null;
}

interface GitHubDiffFile {
  filename: string;
  status?: string;
  additions?: number;
  deletions?: number;
}

interface GitHubPullCommit {
  author?: GitHubUser | null;
  commit?: {
    author?: {
      name?: string;
    };
  };
}

interface GitHubCommitResponse {
  html_url?: string;
  author?: GitHubUser | null;
  commit?: {
    message?: string;
    author?: {
      name?: string;
    };
  };
  files?: GitHubDiffFile[];
}

interface GitHubRepoContributor {
  login?: string;
  avatar_url?: string;
  contributions?: number;
}

const COMMIT_SHA_RE = /^[0-9a-fA-F]{7,40}$/;
const REF_NAME_RE = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/;

/** Parses a PR number, commit SHA, branch/ref, or GitHub PR/commit URL. */
export function parseDiffTarget(
  target: string,
  defaultOwner: string,
  defaultRepo: string,
): ParsedDiffTarget {
  const trimmed = typeof target === 'string' ? target.trim() : '';
  if (!trimmed) {
    throw badRequest('A PR number, commit SHA, or GitHub PR/commit URL is required.');
  }

  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw badRequest('Invalid GitHub URL provided.');
    }

    const host = url.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      throw badRequest('Only github.com pull request or commit URLs are supported.');
    }

    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 4 && parts[2] === 'pull' && /^\d+$/.test(parts[3])) {
      return {
        refType: 'pr',
        owner: parts[0],
        repo: parts[1],
        ref: parts[3],
      };
    }

    if (parts.length >= 4 && parts[2] === 'commit' && isValidRef(parts[3])) {
      return {
        refType: 'commit',
        owner: parts[0],
        repo: parts[1],
        ref: parts[3],
      };
    }

    throw badRequest(
      'Invalid GitHub URL. Expected a pull request (/pull/123) or commit (/commit/<sha>) URL.',
    );
  }

  const prMatch = trimmed.match(/^(?:#|pr:)?(\d+)$/i);
  if (prMatch) {
    return {
      refType: 'pr',
      owner: defaultOwner,
      repo: defaultRepo,
      ref: prMatch[1],
    };
  }

  if (isValidRef(trimmed)) {
    return {
      refType: 'commit',
      owner: defaultOwner,
      repo: defaultRepo,
      ref: trimmed,
    };
  }

  throw badRequest(
    'Invalid diff target. Provide a PR number (#123), commit SHA, branch/ref, or GitHub PR/commit URL.',
  );
}

function isValidRef(value: string): boolean {
  if (COMMIT_SHA_RE.test(value)) return true;
  if (!REF_NAME_RE.test(value)) return false;
  return !value.includes('..') && !value.includes('//') && !value.endsWith('/');
}

function buildHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': 'RepoVision',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchGitHubJson<T>(
  path: string,
  token?: string,
  notFoundMessage?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${GITHUB_API}${path}`, { headers: buildHeaders(token) });
  } catch {
    throw upstreamError('Could not reach GitHub. Check your network connection and try again.');
  }

  if (response.ok) {
    return (await response.json()) as T;
  }

  const status = response.status;
  const remaining = response.headers.get('x-ratelimit-remaining');
  let detail = '';
  try {
    const body = (await response.json()) as { message?: string };
    if (typeof body.message === 'string') detail = body.message;
  } catch {
    // Non-JSON error bodies still carry a useful HTTP status.
  }

  if (status === 401) {
    throw unauthorized('GitHub rejected the authorization. Check your token or use the public path.');
  }
  if (status === 403 || status === 429 || remaining === '0') {
    if (status !== 403 || remaining === '0' || /rate limit/i.test(detail)) {
      throw rateLimited('GitHub API rate limit reached. Try again later or supply a token.');
    }
    throw unauthorized(
      detail ? `GitHub denied access: ${detail}` : 'GitHub denied access to this resource.',
    );
  }
  if (status === 404) {
    throw notFound(notFoundMessage ?? 'The requested GitHub resource was not found.');
  }
  throw upstreamError(`GitHub request failed with status ${status}.`, detail ? [detail] : undefined);
}

async function fetchRepoContributorsBestEffort(
  owner: string,
  repo: string,
  token?: string,
): Promise<GitHubRepoContributor[]> {
  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${owner}/${repo}/contributors?per_page=10`,
      { headers: buildHeaders(token) },
    );
    if (!response.ok) return [];
    const data = (await response.json()) as unknown;
    return Array.isArray(data) ? (data as GitHubRepoContributor[]) : [];
  } catch {
    return [];
  }
}

function normalizeFileStatus(status?: string): DiffChangedFile['status'] {
  if (status === 'added' || status === 'modified' || status === 'removed' || status === 'renamed') {
    return status;
  }
  if (status === 'copied') return 'added';
  return 'modified';
}

function mapChangedFiles(files: GitHubDiffFile[], author?: string): DiffChangedFile[] {
  return files.map((file) => ({
    path: file.filename,
    status: normalizeFileStatus(file.status),
    additions: file.additions ?? 0,
    deletions: file.deletions ?? 0,
    ...(author ? { author } : {}),
  }));
}

function appendRepoContributors(
  contributorsByLogin: Map<string, ContributorSummary>,
  repoContributors: GitHubRepoContributor[],
): void {
  for (const item of repoContributors) {
    const login = item.login?.trim();
    if (!login || contributorsByLogin.has(login)) continue;
    contributorsByLogin.set(login, {
      login,
      avatarUrl: item.avatar_url,
      commits: item.contributions ?? 0,
      additions: 0,
      deletions: 0,
      files: [],
      role: 'Repo maintainer / contributor',
    });
  }
}

async function fetchPullRequestDiff(
  owner: string,
  repo: string,
  ref: string,
  token?: string,
): Promise<{
  title: string;
  url: string;
  changedFiles: DiffChangedFile[];
  contributors: ContributorSummary[];
}> {
  const basePath = `/repos/${owner}/${repo}/pulls/${ref}`;
  const [pr, files, commits, repoContributors] = await Promise.all([
    fetchGitHubJson<GitHubPullResponse>(
      basePath,
      token,
      `Pull request #${ref} was not found in ${owner}/${repo}.`,
    ),
    fetchGitHubJson<GitHubDiffFile[]>(
      `${basePath}/files?per_page=100`,
      token,
      `Files for pull request #${ref} were not found in ${owner}/${repo}.`,
    ),
    fetchGitHubJson<GitHubPullCommit[]>(
      `${basePath}/commits?per_page=50`,
      token,
      `Commits for pull request #${ref} were not found in ${owner}/${repo}.`,
    ),
    fetchRepoContributorsBestEffort(owner, repo, token),
  ]);

  const prAuthor = pr.user?.login;
  const changedFiles = mapChangedFiles(files, prAuthor);
  const totalAdditions = changedFiles.reduce((sum, file) => sum + file.additions, 0);
  const totalDeletions = changedFiles.reduce((sum, file) => sum + file.deletions, 0);
  const filePaths = changedFiles.map((file) => file.path);

  const contributorsByLogin = new Map<string, ContributorSummary>();

  if (prAuthor) {
    contributorsByLogin.set(prAuthor, {
      login: prAuthor,
      avatarUrl: pr.user?.avatar_url,
      commits: 0,
      additions: totalAdditions,
      deletions: totalDeletions,
      files: filePaths,
      role: 'PR author',
    });
  }

  for (const commit of commits) {
    const login = commit.author?.login ?? commit.commit?.author?.name ?? 'unknown';
    const existing = contributorsByLogin.get(login);
    if (existing) {
      existing.commits += 1;
      if (!existing.avatarUrl && commit.author?.avatar_url) {
        existing.avatarUrl = commit.author.avatar_url;
      }
    } else {
      contributorsByLogin.set(login, {
        login,
        avatarUrl: commit.author?.avatar_url,
        commits: 1,
        additions: 0,
        deletions: 0,
        files: [],
        role: 'Commit author',
      });
    }
  }

  appendRepoContributors(contributorsByLogin, repoContributors);

  return {
    title: pr.title?.trim() || `Pull Request #${ref}`,
    url: pr.html_url || `https://github.com/${owner}/${repo}/pull/${ref}`,
    changedFiles,
    contributors: [...contributorsByLogin.values()],
  };
}

async function fetchCommitDiff(
  owner: string,
  repo: string,
  ref: string,
  token?: string,
): Promise<{
  title: string;
  url: string;
  changedFiles: DiffChangedFile[];
  contributors: ContributorSummary[];
}> {
  const [commitData, repoContributors] = await Promise.all([
    fetchGitHubJson<GitHubCommitResponse>(
      `/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`,
      token,
      `Commit "${ref}" was not found in ${owner}/${repo}.`,
    ),
    fetchRepoContributorsBestEffort(owner, repo, token),
  ]);

  const authorLogin =
    commitData.author?.login ?? commitData.commit?.author?.name ?? 'unknown';
  const changedFiles = mapChangedFiles(commitData.files ?? [], authorLogin);
  const totalAdditions = changedFiles.reduce((sum, file) => sum + file.additions, 0);
  const totalDeletions = changedFiles.reduce((sum, file) => sum + file.deletions, 0);

  const contributorsByLogin = new Map<string, ContributorSummary>();
  contributorsByLogin.set(authorLogin, {
    login: authorLogin,
    avatarUrl: commitData.author?.avatar_url,
    commits: 1,
    additions: totalAdditions,
    deletions: totalDeletions,
    files: changedFiles.map((file) => file.path),
    role: 'Commit author',
  });

  appendRepoContributors(contributorsByLogin, repoContributors);

  const firstLine = commitData.commit?.message?.split('\n')[0]?.trim();
  return {
    title: firstLine || ref,
    url: commitData.html_url || `https://github.com/${owner}/${repo}/commit/${ref}`,
    changedFiles,
    contributors: [...contributorsByLogin.values()],
  };
}

/** Computes the blast radius and contributor summary for a PR or commit against an analysis. */
export async function analyzeDiffBlastRadius(
  analysis: StoredAnalysis,
  target: string,
  token?: string,
): Promise<DiffBlastRadiusResult> {
  const { owner: defaultOwner, name: defaultRepo } = analysis.graph.repository;
  const parsed = parseDiffTarget(target, defaultOwner, defaultRepo);

  const diffData =
    parsed.refType === 'pr'
      ? await fetchPullRequestDiff(parsed.owner, parsed.repo, parsed.ref, token)
      : await fetchCommitDiff(parsed.owner, parsed.repo, parsed.ref, token);

  const changedPathSet = new Set(diffData.changedFiles.map((file) => file.path));
  const impactedPathSet = new Set<string>();

  for (const file of diffData.changedFiles) {
    try {
      const impact = analyzeImpact(analysis.graph, `file:${file.path}`, 4);
      for (const impacted of [...impact.direct, ...impact.indirect]) {
        const path =
          impacted.path ??
          (impacted.nodeId.startsWith('file:') ? impacted.nodeId.slice(5) : undefined);
        if (path && !changedPathSet.has(path)) {
          impactedPathSet.add(path);
        }
      }
    } catch {
      // Changed files absent from the analyzed graph (e.g. newly added or excluded) have no reverse edges.
    }
  }

  const modifiedNodeIds: string[] = [];
  const modifiedNodeIdSet = new Set<string>();
  for (const node of analysis.diagram.nodes) {
    if (node.paths.some((path) => changedPathSet.has(path))) {
      modifiedNodeIds.push(node.id);
      modifiedNodeIdSet.add(node.id);
    }
  }

  const impactedNodeIds: string[] = [];
  for (const node of analysis.diagram.nodes) {
    if (modifiedNodeIdSet.has(node.id)) continue;
    if (node.paths.some((path) => impactedPathSet.has(path))) {
      impactedNodeIds.push(node.id);
    }
  }

  const refLabel =
    parsed.refType === 'pr'
      ? `#${parsed.ref}`
      : COMMIT_SHA_RE.test(parsed.ref)
        ? parsed.ref.slice(0, 7)
        : parsed.ref;

  return {
    refType: parsed.refType,
    refLabel,
    title: diffData.title,
    url: diffData.url,
    changedFiles: diffData.changedFiles,
    modifiedNodeIds,
    impactedNodeIds,
    impactedPaths: [...impactedPathSet],
    contributors: diffData.contributors,
  };
}

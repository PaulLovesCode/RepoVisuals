import { badRequest } from '../types/app.types';

const VALID_SEGMENT = /^[A-Za-z0-9_.-]+$/;
const SUPPORTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.py']);
const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  'vendor',
  'coverage',
  '.git',
  'out',
]);

export interface GitHubPath {
  owner: string;
  name: string;
  branch?: string;
  treePath?: string;
}

function decodeSegment(value: string, label: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw badRequest(`The ${label} in the repository URL is not valid URL encoding.`);
  }
}

/** Parse a GitHub URL such as https://github.com/owner/repo/tree/main/src. */
export function parseGitHubUrl(input: string): GitHubPath {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) {
    throw badRequest('repositoryUrl is required. Example: https://github.com/owner/repo');
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    try {
      url = new URL(`https://${raw}`);
    } catch {
      throw badRequest('repositoryUrl must be a valid URL, e.g. https://github.com/owner/repo');
    }
  }

  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw badRequest(`Only github.com URLs are supported (received "${host}").`);
  }

  const parts = url.pathname.split('/').filter(Boolean).map((part) => decodeSegment(part, 'path'));
  if (parts.some((part) => part === '..' || part === '.')) {
    throw badRequest('Repository URLs must not contain path traversal segments ("..").');
  }
  if (parts.length < 2) {
    throw badRequest('repositoryUrl must include both an owner and a repository name.');
  }

  const owner = parts[0]!;
  const name = parts[1]!.replace(/\.git$/i, '');
  if (!VALID_SEGMENT.test(owner) || owner === '..' || owner === '.') {
    throw badRequest('The owner in repositoryUrl contains unsupported characters. Use letters, numbers, ".", "_" or "-".');
  }
  if (!name || !VALID_SEGMENT.test(name)) {
    throw badRequest('The repository name in repositoryUrl contains unsupported characters. Use letters, numbers, ".", "_" or "-".');
  }

  const result: GitHubPath = { owner, name };
  const marker = parts[2]?.toLowerCase();
  if (marker === 'tree' || marker === 'blob') {
    const branch = parts[3];
    if (!branch) {
      throw badRequest(`The repository URL has a /${marker}/ suffix but no branch name.`);
    }
    result.branch = validateBranch(branch);
    result.treePath = parts.slice(4).join('/');
  }

  return result;
}

/** Accept an optional branch, rejecting traversal and control characters. */
export function validateBranch(branch?: string): string | undefined {
  if (branch === undefined || branch === null) return undefined;
  const value = typeof branch === 'string' ? branch.trim() : String(branch).trim();
  if (!value) return undefined;
  if (value.includes('..')) {
    throw badRequest('Branch names must not contain "..".');
  }
  if (/[\x00-\x1f\x7f\\]/.test(value)) {
    throw badRequest('Branch names must not contain control characters or backslashes.');
  }
  return value;
}

/** True for source files we know how to analyze. */
export function isSupportedFile(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').toLowerCase();
  const segments = normalized.split('/');
  if (segments.some((segment) => EXCLUDED_DIRS.has(segment))) return false;

  const file = segments[segments.length - 1] ?? '';
  if (!file || file.startsWith('.')) return false;
  if (file.endsWith('.d.ts')) return false;
  if (/\.(min|bundle)\.[a-z]+$/.test(file) || file.startsWith('bundle.')) return false;

  const dot = file.lastIndexOf('.');
  return dot > 0 && SUPPORTED_EXTENSIONS.has(file.slice(dot));
}

/** Guard any repository-relative path before looking it up in the in-memory store. */
export function assertSafeRepoPath(path: string): void {
  if (typeof path !== 'string' || !path.trim()) {
    throw badRequest('A repository-relative file path is required.');
  }
  const value = path.trim();
  if (value.includes('\0')) throw badRequest('File paths must not contain null bytes.');
  if (value.includes('\\')) throw badRequest('File paths must use forward slashes ("/").');
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    throw badRequest('Absolute file paths are not allowed.');
  }
  if (value.split('/').some((part) => part === '..')) {
    throw badRequest('File paths must not contain "..".');
  }
}

/** Small label used for file nodes and source responses. */
export function languageForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (/\.(ts|mts|cts)$/.test(lower)) return 'typescript';
  if (lower.endsWith('.py')) return 'python';
  return 'javascript';
}

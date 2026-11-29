import { GITHUB_API, GITHUB_API_VERSION } from './github.service';

const README_TIMEOUT_MS = 8_000;
const MAX_README_CHARS = 8_000;

/** Remove badge lines, HTML comments/tags and Markdown noise that add no meaning. */
function cleanReadme(raw: string): string {
  const withoutComments = raw.replace(/<!--[\s\S]*?-->/g, '');
  const lines = withoutComments
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    // Pure badge/image lines: [![build](...)](...) or ![logo](...)
    .filter((line) => !/^\s*\[?!\[[^\]]*\]\([^)]*\)\]?(\([^)]*\))?\s*$/.test(line))
    .map((line) =>
      line
        .replace(/<[^>]+>/g, '')
        // Inline images (screenshots, logos) add no prose; inline links keep their text.
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .trimEnd(),
    );

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_README_CHARS);
}

/**
 * Best-effort README fetch. GitHub's `/readme` endpoint resolves the correct
 * filename automatically (README.md, README.rst, …) for both public and private
 * repositories. Any failure is non-fatal: the caller falls back to evidence-only
 * copy, so a missing or rate-limited README never breaks an analysis.
 */
export async function fetchReadme(
  owner: string,
  name: string,
  ref: string,
  token?: string,
): Promise<string | null> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.raw+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': 'RepoVision',
  };
  // The token only ever travels in a header, never in a URL or a log.
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/readme` +
        `?ref=${encodeURIComponent(ref)}`,
      { headers, signal: AbortSignal.timeout(README_TIMEOUT_MS) },
    );
    if (!response.ok) return null;
    const cleaned = cleanReadme(await response.text());
    return cleaned.length > 0 ? cleaned : null;
  } catch {
    return null;
  }
}

import { useEffect, useState, type FormEvent } from 'react';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { Icon } from '../components/common/Icons';
import { Spinner } from '../components/common/Spinner';
import { StatusPill } from '../components/common/StatusPill';
import { analyzePrivateRepository, analyzeRepository } from '../services/api';
import type { AnalyzeResponse } from '../types';

type Mode = 'public' | 'myk';
type Phase = 'idle' | 'fetching' | 'parsing' | 'building';

const phaseCopy: Record<Phase, string> = {
  idle: 'Analyze repository',
  fetching: 'Fetching source files…',
  parsing: 'Parsing AST…',
  building: 'Drawing the flowchart…',
};

// Verified against the live analyzer: small enough for the file/size limits.
const examples = [
  { label: 'expressjs/body-parser', url: 'https://github.com/expressjs/body-parser' },
  { label: 'vercel/ms', url: 'https://github.com/vercel/ms' },
  { label: 'mksglu/sequelize-ts', url: 'https://github.com/mksglu/sequelize-ts' },
  { label: 'psf/requests', url: 'https://github.com/psf/requests' },
];

const steps = [
  {
    number: '01',
    title: 'Connect a repository',
    body: 'Point RepoVision at a public GitHub repository, or supply a scoped token for one you own.',
  },
  {
    number: '02',
    title: 'Read the overview',
    body: 'Gemini groups real paths into a flowchart and writes a short overview of the code.',
  },
  {
    number: '03',
    title: 'Click a block',
    body: 'Open the real source, jump to GitHub at the exact line, and trace a possible impact.',
  },
];

function isValidGitHubUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const host = url.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') return false;
    return url.pathname.split('/').filter(Boolean).length >= 2;
  } catch {
    return false;
  }
}

function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
        <path d="M3.5 3.5h10v10h-10zM18.5 3.5h10v10h-10zM3.5 18.5h10v10h-10z" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-slate-300" />
        <path d="M18.5 18.5h10v10h-10z" fill="currentColor" className="text-accent" />
        <path d="M13.5 8.5h5M8.5 13.5v5M23.5 13.5v5" stroke="currentColor" strokeWidth="1.5" className="text-accent-dim" />
      </svg>
      <span className="text-[17px] font-semibold tracking-tight text-slate-100">RepoVision</span>
    </div>
  );
}

interface RecentAnalysis {
  id: string;
  label: string;
}

interface HomeProps {
  onAnalyzed: (response: AnalyzeResponse) => void;
  onOpenAnalysis: (id: string) => void;
  notice?: string | null;
}

const RECENT_KEY = 'repovision.recent-analyses';

function readRecents(): RecentAnalysis[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentAnalysis =>
        Boolean(item && typeof item === 'object' &&
          typeof (item as RecentAnalysis).id === 'string' &&
          typeof (item as RecentAnalysis).label === 'string'))
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function Home({ onAnalyzed, onOpenAnalysis, notice }: HomeProps) {
  const [mode, setMode] = useState<Mode>('public');
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [token, setToken] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [recents, setRecents] = useState<RecentAnalysis[]>(() => readRecents());

  const busy = phase !== 'idle';

  // Copy advances while the single analysis request is in flight. No fake percentages.
  useEffect(() => {
    if (phase === 'fetching') {
      const timer = window.setTimeout(() => setPhase('parsing'), 1200);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'parsing') {
      const timer = window.setTimeout(() => setPhase('building'), 2600);
      return () => window.clearTimeout(timer);
    }
  }, [phase]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const url = repoUrl.trim();
    if (!isValidGitHubUrl(url)) {
      setError('Enter a GitHub repository URL, for example https://github.com/owner/repo.');
      return;
    }
    if (mode === 'myk' && !token.trim()) {
      setError('A fine-grained personal access token is required for MYK repositories.');
      return;
    }

    const submittedToken = token.trim();
    const submittedBranch = branch.trim() || undefined;
    setPhase('fetching');
    try {
      const response =
        mode === 'myk'
          ? await analyzePrivateRepository(url, submittedToken, submittedBranch)
          : await analyzeRepository(url, submittedBranch);

      if (!response.summary.repository.isPrivate) {
        const { owner, name } = response.summary.repository;
        const label = `${owner}/${name}`;
        const next = [
          { id: response.id, label },
          ...recents.filter((item) => item.id !== response.id && item.label !== label),
        ].slice(0, 4);
        setRecents(next);
        try {
          localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        } catch {
          // Private browsing may block storage; recents stay in React state only.
        }
      }
      onAnalyzed(response);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Analysis failed.');
    } finally {
      setToken('');
      setPhase('idle');
    }
  }

  return (
    <div className="relative min-h-full overflow-hidden bg-ink-950">
      <div className="pointer-events-none absolute inset-0 dot-grid" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/30 to-transparent" aria-hidden="true" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 py-7 sm:px-10">
        <header className="flex items-center justify-between">
          <Wordmark />
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-500 sm:inline">A flowchart of the code, down to the line.</span>
            <StatusPill tone="neutral">Local analysis</StatusPill>
          </div>
        </header>

        <main className="flex flex-1 flex-col justify-center py-14">
          <div className="max-w-2xl">
            <div className="mb-5 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-accent/80">
              <span className="h-px w-6 bg-accent/50" />
              Repository intelligence
            </div>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-slate-50 sm:text-[52px]">
              Don&apos;t just read code.
              <br />
              <span className="text-slate-400">Understand how it works.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-400">
              RepoVision turns a repository into a clickable flowchart. Read the overview, open the real source,
              and see what a change could touch.
            </p>
          </div>

          <div className="mt-10 grid gap-3 sm:grid-cols-3">
            {steps.map((step) => (
              <div key={step.number} className="rounded-md border border-ink-700 bg-ink-900/70 p-4">
                <div className="font-mono text-[11px] tracking-wider text-accent/70">{step.number}</div>
                <h2 className="mt-2 text-sm font-medium text-slate-200">{step.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{step.body}</p>
              </div>
            ))}
          </div>

          <section className="mt-8 overflow-hidden rounded-lg border border-ink-700 bg-ink-900/90 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.9)]">
            <div className="flex items-center gap-1 border-b border-ink-700 px-4 pt-3">
              <button
                type="button"
                onClick={() => { setMode('public'); setError(null); }}
                disabled={busy}
                className={`-mb-px border-b-2 px-3 pb-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  mode === 'public' ? 'border-accent text-accent-soft' : 'border-transparent text-slate-500 hover:text-slate-300'
                }`}
              >
                Public repository
              </button>
              <button
                type="button"
                onClick={() => { setMode('myk'); setError(null); }}
                disabled={busy}
                className={`-mb-px border-b-2 px-3 pb-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  mode === 'myk' ? 'border-accent text-accent-soft' : 'border-transparent text-slate-500 hover:text-slate-300'
                }`}
              >
                MYK · private access
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5">
              <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-slate-400">GitHub repository URL</span>
                  <div className="relative">
                    <Icon name="repo" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={repoUrl}
                      onChange={(event) => setRepoUrl(event.target.value)}
                      placeholder="https://github.com/owner/repo"
                      spellCheck={false}
                      autoComplete="off"
                      disabled={busy}
                      className="w-full rounded-md border border-ink-600 bg-ink-950/70 py-2.5 pl-9 pr-3 font-mono text-[13px] text-slate-200 placeholder:text-slate-600 focus:border-accent/60 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-slate-400">Branch <span className="text-slate-600">(optional)</span></span>
                  <div className="relative">
                    <Icon name="branch" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={branch}
                      onChange={(event) => setBranch(event.target.value)}
                      placeholder="main"
                      spellCheck={false}
                      autoComplete="off"
                      disabled={busy}
                      className="w-full rounded-md border border-ink-600 bg-ink-950/70 py-2.5 pl-9 pr-3 font-mono text-[13px] text-slate-200 placeholder:text-slate-600 focus:border-accent/60 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </label>
              </div>

              {mode === 'myk' && (
                <div className="mt-4 rounded-md border border-ink-700 bg-ink-850/60 p-4">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-slate-400">Fine-grained personal access token</span>
                    <div className="relative">
                      <Icon name="lock" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        type="password"
                        value={token}
                        onChange={(event) => setToken(event.target.value)}
                        placeholder="github_pat_…"
                        spellCheck={false}
                        autoComplete="off"
                        disabled={busy}
                        className="w-full rounded-md border border-ink-600 bg-ink-950/70 py-2.5 pl-9 pr-3 font-mono text-[13px] text-slate-200 placeholder:text-slate-600 focus:border-accent/60 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  </label>
                  <div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-500">
                    <p>
                      Create a token scoped to the target repository with <span className="font-mono text-slate-300">Contents: read</span> and{' '}
                      <span className="font-mono text-slate-300">Metadata: read</span>.{' '}
                      <a
                        href="https://github.com/settings/personal-access-tokens/new"
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent-soft underline underline-offset-2 hover:text-accent"
                      >
                        Create a fine-grained token
                        <Icon name="external" className="ml-1 inline h-3 w-3" />
                      </a>
                    </p>
                    <p>The token is sent only in an Authorization header, kept in memory for this request, and never stored in the browser. It is cleared as soon as the request finishes.</p>
                    <p className="text-amber-300/80">Organization-owned repositories may require administrator approval for fine-grained tokens.</p>
                  </div>
                </div>
              )}

              {notice && <ErrorBanner title="Saved analysis could not be opened" message={notice} className="mt-4" />}
              {error && <ErrorBanner title="Analysis could not start" message={error} onDismiss={() => setError(null)} className="mt-4" />}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-w-[190px] items-center justify-center gap-2.5 rounded-md border border-accent/40 bg-accent/15 px-4 py-2.5 text-sm font-medium text-accent-soft transition-colors hover:bg-accent/25 disabled:cursor-wait disabled:opacity-80"
                >
                  {busy ? <Spinner className="h-4 w-4" /> : <Icon name="arrowRight" className="h-4 w-4" />}
                  {phaseCopy[phase]}
                </button>
                <p className="text-xs text-slate-600">Analysis runs locally; no repository contents are retained on this device.</p>
              </div>
            </form>
          </section>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-slate-600">Try</span>
            {examples.map((example) => (
              <button
                key={example.label}
                type="button"
                disabled={busy}
                onClick={() => { setRepoUrl(example.url); setMode('public'); setError(null); }}
                className="rounded border border-ink-700 bg-ink-900/60 px-2.5 py-1 font-mono text-[11px] text-slate-400 transition-colors hover:border-ink-600 hover:text-slate-200 disabled:opacity-50"
              >
                {example.label}
              </button>
            ))}
            <span className="ml-1 text-[11px] text-slate-600">Large repositories may hit file limits; warnings appear in the workspace.</span>
          </div>

          {recents.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-slate-600">Recent</span>
              {recents.map((recent) => (
                <button
                  key={recent.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onOpenAnalysis(recent.id)}
                  className="rounded border border-ink-700 bg-ink-900/60 px-2.5 py-1 font-mono text-[11px] text-slate-400 transition-colors hover:border-ink-600 hover:text-slate-200 disabled:opacity-50"
                >
                  {recent.label}
                </button>
              ))}
              <span className="ml-1 text-[11px] text-slate-600">Available until the server restarts.</span>
            </div>
          )}
        </main>

        <footer className="flex items-center justify-between border-t border-ink-800 py-4 font-mono text-[11px] text-slate-600">
          <span>RepoVision</span>
          <span>Flowchart → source → impact</span>
        </footer>
      </div>
    </div>
  );
}

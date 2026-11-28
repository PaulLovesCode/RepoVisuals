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
      <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
        <path d="M3.5 3.5h10v10h-10zM18.5 3.5h10v10h-10zM3.5 18.5h10v10h-10z" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-[#2F3437]" />
        <path d="M18.5 18.5h10v10h-10z" fill="currentColor" className="text-[#111111]" />
        <path d="M13.5 8.5h5M8.5 13.5v5M23.5 13.5v5" stroke="currentColor" strokeWidth="1.5" className="text-[#787774]" />
      </svg>
      <span className="text-[16px] font-semibold tracking-tight text-[#111111]">RepoVision</span>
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
    <div className="relative min-h-full overflow-hidden bg-[#F7F6F3] text-[#111111]">
      <div className="pointer-events-none absolute inset-0 dot-grid" aria-hidden="true" />

      <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col px-6 py-8 sm:px-10">
        <header className="flex items-center justify-between border-b border-[#EAEAEA] pb-5">
          <Wordmark />
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-[#787774] sm:inline">Architecture flowchart, down to the line.</span>
            <StatusPill tone="neutral">Local analysis</StatusPill>
          </div>
        </header>

        <main className="flex flex-1 flex-col justify-center py-14 sm:py-20">
          <div className="fade-enter max-w-2xl">
            <div className="mb-5 flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.16em] text-[#787774]">
              <span className="h-px w-6 bg-[#D4D3CF]" />
              Repository intelligence
            </div>
            <h1 className="font-serif text-[44px] font-normal leading-[1.06] tracking-[-0.03em] text-[#111111] sm:text-[58px]">
              Don&apos;t just read code.
              <br />
              <span className="italic text-[#787774]">Understand how it works.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-[1.65] text-[#2F3437]">
              RepoVision turns a GitHub repository into an interactive architecture diagram. Explore grouped modules,
              open the real source, and trace what a change touches.
            </p>
          </div>

          <div className="fade-enter mt-10 grid gap-3 sm:grid-cols-3" style={{ animationDelay: '70ms' }}>
            {steps.map((step) => (
              <div
                key={step.number}
                className="rounded-lg border border-[#EAEAEA] bg-white p-5 transition-[border-color,box-shadow] duration-200 hover:border-[#D4D3CF] hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)]"
              >
                <div className="font-mono text-[11px] tracking-wider text-[#787774]">{step.number}</div>
                <h2 className="mt-2.5 text-[14px] font-semibold text-[#111111]">{step.title}</h2>
                <p className="mt-1.5 text-[12px] leading-[1.6] text-[#787774]">{step.body}</p>
              </div>
            ))}
          </div>

          <section
            className="fade-enter mt-8 overflow-hidden rounded-lg border border-[#EAEAEA] bg-white"
            style={{ animationDelay: '140ms' }}
          >
            <div className="flex items-center gap-1 border-b border-[#EAEAEA] px-5 pt-3">
              <button
                type="button"
                onClick={() => { setMode('public'); setError(null); }}
                disabled={busy}
                className={`-mb-px border-b-2 px-3 pb-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  mode === 'public' ? 'border-[#111111] text-[#111111]' : 'border-transparent text-[#787774] hover:text-[#2F3437]'
                }`}
              >
                Public repository
              </button>
              <button
                type="button"
                onClick={() => { setMode('myk'); setError(null); }}
                disabled={busy}
                className={`-mb-px border-b-2 px-3 pb-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  mode === 'myk' ? 'border-[#111111] text-[#111111]' : 'border-transparent text-[#787774] hover:text-[#2F3437]'
                }`}
              >
                MYK · private access
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6">
              <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[#2F3437]">GitHub repository URL</span>
                  <div className="relative">
                    <Icon name="repo" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA1AA]" />
                    <input
                      type="text"
                      value={repoUrl}
                      onChange={(event) => setRepoUrl(event.target.value)}
                      placeholder="https://github.com/owner/repo"
                      spellCheck={false}
                      autoComplete="off"
                      disabled={busy}
                      className="w-full rounded-md border border-[#EAEAEA] bg-[#FBFBFA] py-2.5 pl-9 pr-3 font-mono text-[13px] text-[#111111] placeholder:text-[#9AA1AA] focus:border-[#111111] focus:bg-white focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[#2F3437]">Branch <span className="text-[#9AA1AA]">(optional)</span></span>
                  <div className="relative">
                    <Icon name="branch" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA1AA]" />
                    <input
                      type="text"
                      value={branch}
                      onChange={(event) => setBranch(event.target.value)}
                      placeholder="main"
                      spellCheck={false}
                      autoComplete="off"
                      disabled={busy}
                      className="w-full rounded-md border border-[#EAEAEA] bg-[#FBFBFA] py-2.5 pl-9 pr-3 font-mono text-[13px] text-[#111111] placeholder:text-[#9AA1AA] focus:border-[#111111] focus:bg-white focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </label>
              </div>

              {mode === 'myk' && (
                <div className="mt-4 rounded-md border border-[#EAEAEA] bg-[#FBFBFA] p-4">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-[#2F3437]">Fine-grained personal access token</span>
                    <div className="relative">
                      <Icon name="lock" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA1AA]" />
                      <input
                        type="password"
                        value={token}
                        onChange={(event) => setToken(event.target.value)}
                        placeholder="github_pat_…"
                        spellCheck={false}
                        autoComplete="off"
                        disabled={busy}
                        className="w-full rounded-md border border-[#EAEAEA] bg-white py-2.5 pl-9 pr-3 font-mono text-[13px] text-[#111111] placeholder:text-[#9AA1AA] focus:border-[#111111] focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  </label>
                  <div className="mt-3 space-y-2 text-xs leading-relaxed text-[#787774]">
                    <p>
                      Create a token scoped to the target repository with <span className="rounded bg-[#F7F6F3] px-1 py-0.5 font-mono text-[#111111]">Contents: read</span> and{' '}
                      <span className="rounded bg-[#F7F6F3] px-1 py-0.5 font-mono text-[#111111]">Metadata: read</span>.{' '}
                      <a
                        href="https://github.com/settings/personal-access-tokens/new"
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-[#111111] underline underline-offset-2 hover:opacity-75"
                      >
                        Create a fine-grained token
                        <Icon name="external" className="ml-1 inline h-3 w-3" />
                      </a>
                    </p>
                    <p>The token is sent only in an Authorization header, kept in memory for this request, and never stored in the browser.</p>
                    <p className="text-[#956400]">Organization-owned repositories may require administrator approval for fine-grained tokens.</p>
                  </div>
                </div>
              )}

              {notice && <ErrorBanner title="Saved analysis could not be opened" message={notice} className="mt-4" />}
              {error && <ErrorBanner title="Analysis could not start" message={error} onDismiss={() => setError(null)} className="mt-4" />}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-w-[196px] items-center justify-center gap-2.5 rounded-md bg-[#111111] px-4 py-2.5 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#2F3437] active:scale-[0.98] disabled:cursor-wait disabled:opacity-75"
                >
                  {busy ? <Spinner className="h-4 w-4" /> : <Icon name="arrowRight" className="h-4 w-4" />}
                  {phaseCopy[phase]}
                </button>
                <p className="text-xs text-[#787774]">Analysis runs locally; no repository contents are retained on this device.</p>
              </div>
            </form>
          </section>

          <div className="fade-enter mt-5 flex flex-wrap items-center gap-2" style={{ animationDelay: '200ms' }}>
            <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-[#787774]">Try</span>
            {examples.map((example) => (
              <button
                key={example.label}
                type="button"
                disabled={busy}
                onClick={() => { setRepoUrl(example.url); setMode('public'); setError(null); }}
                className="rounded border border-[#EAEAEA] bg-white px-2.5 py-1 font-mono text-[11px] text-[#2F3437] transition-colors hover:border-[#D4D3CF] hover:bg-[#FBFBFA] disabled:opacity-50"
              >
                {example.label}
              </button>
            ))}
          </div>

          {recents.length > 0 && (
            <div className="fade-enter mt-3 flex flex-wrap items-center gap-2" style={{ animationDelay: '240ms' }}>
              <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-[#787774]">Recent</span>
              {recents.map((recent) => (
                <button
                  key={recent.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onOpenAnalysis(recent.id)}
                  className="rounded border border-[#EAEAEA] bg-white px-2.5 py-1 font-mono text-[11px] text-[#2F3437] transition-colors hover:border-[#D4D3CF] hover:bg-[#FBFBFA] disabled:opacity-50"
                >
                  {recent.label}
                </button>
              ))}
              <span className="ml-1 text-[11px] text-[#9AA1AA]">Available until the server restarts.</span>
            </div>
          )}
        </main>

        <footer className="flex items-center justify-between border-t border-[#EAEAEA] py-4 font-mono text-[11px] text-[#787774]">
          <span>RepoVision</span>
          <span>Flowchart → source → impact</span>
        </footer>
      </div>
    </div>
  );
}

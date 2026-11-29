import { useState, type FormEvent } from 'react';
import { postDiffImpact } from '../../services/api';
import type { ContributorSummary, DiffBlastRadiusResult, DiffChangedFile, RepoDiagram } from '../../types';
import { ErrorBanner } from '../common/ErrorBanner';
import { Icon } from '../common/Icons';
import { Spinner } from '../common/Spinner';
import { ContributorPieChart } from './ContributorPieChart';

export interface DiffBlastPanelProps {
  analysisId: string;
  repoUrl: string;
  isPrivate?: boolean;
  diagram: RepoDiagram;
  onHighlightDiff: (modifiedIds: string[], impactedIds: string[]) => void;
  onClearDiff: () => void;
  onHighlightContributor: (nodeIds: string[]) => void;
  onSelectFile: (path: string) => void;
  onSelectNodeId: (nodeId: string) => void;
  onClose: () => void;
}

const STATUS_BADGE_STYLES: Record<DiffChangedFile['status'], string> = {
  added: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  modified: 'border-amber-200 bg-amber-50 text-amber-700',
  removed: 'border-red-200 bg-red-50 text-red-700',
  renamed: 'border-sky-200 bg-sky-50 text-sky-700',
};

function ContributorCard({
  contributor,
  onSelectFile,
}: {
  contributor: ContributorSummary;
  onSelectFile: (path: string) => void;
}) {
  const initial = contributor.login.slice(0, 1).toUpperCase() || '?';

  return (
    <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {contributor.avatarUrl ? (
            <img
              src={contributor.avatarUrl}
              alt={contributor.login}
              className="h-6 w-6 shrink-0 rounded-full border border-[#EAEAEA] object-cover"
            />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#EAEAEA] bg-white font-mono text-[10px] font-semibold text-[#1F2328]">
              {initial}
            </span>
          )}
          <span className="truncate text-[12px] font-medium text-[#111111]">
            {contributor.login}
          </span>
        </div>
        {contributor.role && (
          <span className="shrink-0 rounded border border-[#DEE1E5] bg-white px-1.5 py-0.5 font-mono text-[9px] font-medium text-[#787774]">
            {contributor.role}
          </span>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[#787774]">
        <span>
          {contributor.commits} {contributor.commits === 1 ? 'commit' : 'commits'}
        </span>
        <span className="text-[#DEE1E5]">·</span>
        <span className="text-emerald-700">+{contributor.additions}</span>
        <span className="text-red-600">-{contributor.deletions}</span>
      </div>

      {contributor.files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {contributor.files.slice(0, 6).map((filePath) => (
            <button
              key={filePath}
              type="button"
              onClick={() => onSelectFile(filePath)}
              title={filePath}
              className="max-w-full truncate rounded border border-[#EAEAEA] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#1F2328] transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
            >
              {filePath.split('/').pop() || filePath}
            </button>
          ))}
          {contributor.files.length > 6 && (
            <span className="px-1 py-0.5 font-mono text-[10px] text-[#787774]">
              +{contributor.files.length - 6} more
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function DiffBlastPanel({
  analysisId,
  repoUrl,
  isPrivate = false,
  diagram,
  onHighlightDiff,
  onClearDiff,
  onHighlightContributor,
  onSelectFile,
  onSelectNodeId,
  onClose,
}: DiffBlastPanelProps) {
  const [target, setTarget] = useState('');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiffBlastRadiusResult | null>(null);
  const [selectedContributor, setSelectedContributor] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = target.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    setSelectedContributor(null);
    onHighlightContributor([]);
    try {
      const response = await postDiffImpact(
        analysisId,
        trimmed,
        isPrivate ? token.trim() || undefined : undefined,
      );
      setResult(response);
      onHighlightDiff(response.modifiedNodeIds, response.impactedNodeIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze diff.');
    } finally {
      setLoading(false);
    }
  }

  function handleClear() {
    setResult(null);
    setError(null);
    setSelectedContributor(null);
    onHighlightContributor([]);
    onClearDiff();
  }

  function handleContributorSelect(contributor: ContributorSummary | null) {
    setSelectedContributor(contributor?.login ?? null);
    if (!contributor) {
      onHighlightContributor([]);
      return;
    }
    const contributorFileSet = new Set(contributor.files);
    const matchedNodeIds = diagram.nodes
      .filter((node) => node.paths.some((p) => contributorFileSet.has(p)))
      .map((node) => node.id);
    onHighlightContributor(matchedNodeIds);
  }

  return (
    <aside
      aria-label="PR and commit diff blast radius"
      className="flex h-full w-full shrink-0 flex-col border-l border-[#EAEAEA] bg-white lg:w-[390px]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EAEAEA] px-4 py-3">
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#787774]">
            Diff blast radius
          </div>
          <h2 className="truncate text-[14px] font-semibold text-[#111111]">
            PR &amp; Commit Impact
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close diff panel"
          title="Close diff panel"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#EAEAEA] text-[#787774] transition-colors hover:bg-[#F7F6F3] hover:text-[#111111]"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="shrink-0 space-y-2 border-b border-[#EAEAEA] bg-[#F7F6F3]/60 px-4 py-3">
        <div>
          <label htmlFor="diff-target-input" className="mb-1 block text-[11px] font-medium text-[#1F2328]">
            PR URL, Commit URL, or Commit SHA
          </label>
          <input
            id="diff-target-input"
            type="text"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder={`${repoUrl.replace(/\/+$/, '')}/pull/12 or abc1234`}
            className="w-full rounded-md border border-[#DEE1E5] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#111111] placeholder:text-[#787774]/70 focus:border-[#111111] focus:outline-none"
          />
        </div>

        {isPrivate && (
          <div>
            <label htmlFor="diff-token-input" className="mb-1 block text-[11px] font-medium text-[#1F2328]">
              GitHub Token <span className="font-normal text-[#787774]">(optional, for private repo)</span>
            </label>
            <input
              id="diff-token-input"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_..."
              autoComplete="off"
              className="w-full rounded-md border border-[#DEE1E5] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#111111] placeholder:text-[#787774]/70 focus:border-[#111111] focus:outline-none"
            />
          </div>
        )}

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="submit"
            disabled={loading || !target.trim()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#111111] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#2F3437] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <Spinner className="h-3.5 w-3.5" />
                Analyzing diff…
              </>
            ) : (
              <>
                <Icon name="impact" className="h-3.5 w-3.5" />
                Analyze Diff
              </>
            )}
          </button>
          {result && (
            <button
              type="button"
              onClick={handleClear}
              className="rounded-md border border-[#DEE1E5] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1F2328] transition-colors hover:bg-[#F7F6F3]"
            >
              Clear highlight
            </button>
          )}
        </div>
      </form>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {error && <ErrorBanner title="Diff analysis failed" message={error} className="mb-3 text-xs" />}

        {!result && !loading && !error && (
          <div className="rounded-lg border border-dashed border-[#DEE1E5] bg-[#F7F6F3]/60 p-4 text-[12px] leading-relaxed text-[#787774]">
            Paste a GitHub PR URL, commit URL, or commit SHA above to highlight modified architecture blocks in{' '}
            <span className="font-medium text-amber-700">amber</span> and potentially impacted downstream blocks in{' '}
            <span className="font-medium text-red-700">red</span>.
          </div>
        )}

        {result && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded border border-[#DEE1E5] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#787774]">
                      {result.refType}
                    </span>
                    <span className="truncate font-mono text-[10px] text-[#787774]">
                      {result.refLabel}
                    </span>
                  </div>
                  <h3 className="mt-1 text-[13px] font-semibold leading-snug text-[#111111]">
                    {result.title}
                  </h3>
                </div>
                {result.url && (
                  <a
                    href={result.url}
                    target="_blank"
                    rel="noreferrer"
                    title="Open on GitHub"
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#EAEAEA] bg-white px-2 py-1 text-[10px] font-medium text-[#1F2328] transition-colors hover:bg-[#F7F6F3]"
                  >
                    GitHub
                    <Icon name="external" className="h-3 w-3 text-[#787774]" />
                  </a>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#111111]">Modified</div>
                    <div className="font-mono text-[10px] text-amber-800">
                      {result.modifiedNodeIds.length} {result.modifiedNodeIds.length === 1 ? 'block' : 'blocks'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50/70 px-2.5 py-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#111111]">Impacted</div>
                    <div className="font-mono text-[10px] text-red-800">
                      {result.impactedNodeIds.length} {result.impactedNodeIds.length === 1 ? 'block' : 'blocks'}
                    </div>
                  </div>
                </div>
              </div>

              {(result.modifiedNodeIds.length > 0 || result.impactedNodeIds.length > 0) && (
                <div className="mt-2.5 flex flex-wrap gap-1">
                  {result.modifiedNodeIds.map((nodeId) => (
                    <button
                      key={`mod-${nodeId}`}
                      type="button"
                      onClick={() => onSelectNodeId(nodeId)}
                      className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 transition-colors hover:bg-amber-100"
                    >
                      {nodeId}
                    </button>
                  ))}
                  {result.impactedNodeIds.map((nodeId) => (
                    <button
                      key={`imp-${nodeId}`}
                      type="button"
                      onClick={() => onSelectNodeId(nodeId)}
                      className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 font-mono text-[10px] text-red-800 transition-colors hover:bg-red-100"
                    >
                      {nodeId}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#787774]">
                  Changed Files · {result.changedFiles.length}
                </h4>
              </div>
              {result.changedFiles.length === 0 ? (
                <p className="text-[12px] text-[#787774]">No changed files reported.</p>
              ) : (
                <ul className="space-y-1">
                  {result.changedFiles.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => onSelectFile(file.path)}
                        title={file.path}
                        className="flex w-full items-center justify-between gap-2 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-left transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Icon name="file" className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
                          <span className="truncate font-mono text-[11px] text-[#1F2328]">
                            {file.path}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]">
                          <span className="text-emerald-700">+{file.additions}</span>
                          <span className="text-red-600">-{file.deletions}</span>
                          <span
                            className={`rounded border px-1 py-0.5 text-[9px] uppercase ${STATUS_BADGE_STYLES[file.status]}`}
                          >
                            {file.status}
                          </span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h4 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#787774]">
                Contributors &amp; What They Contributed · {result.contributors.length}
              </h4>
              {result.contributors.length === 0 ? (
                <p className="text-[12px] text-[#787774]">No contributor details available.</p>
              ) : (
                <div className="space-y-3">
                  <ContributorPieChart
                    contributors={result.contributors}
                    onSelectContributor={handleContributorSelect}
                    selectedLogin={selectedContributor}
                  />
                  <div className="space-y-2">
                    {result.contributors.map((contributor) => (
                      <ContributorCard
                        key={contributor.login}
                        contributor={contributor}
                        onSelectFile={onSelectFile}
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}

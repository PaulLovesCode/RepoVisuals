import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BragVideoModal } from '../components/common/BragVideoModal';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { ExportMenu } from '../components/common/ExportMenu';
import { Icon } from '../components/common/Icons';
import { StatusPill } from '../components/common/StatusPill';
import { SourceCodeViewer } from '../components/editor/SourceCodeViewer';
import { AskCodebasePanel } from '../components/explorer/AskCodebasePanel';
import { DiffBlastPanel } from '../components/explorer/DiffBlastPanel';
import { ImpactAnalysisPanel } from '../components/explorer/ImpactAnalysisPanel';
import { RepoXrayModal } from '../components/explorer/RepoXrayModal';
import { WalkthroughPanel } from '../components/explorer/WalkthroughPanel';
import { DiagramCanvas } from '../components/graph/DiagramCanvas';
import { deleteAnalysis, getFiles, getImpact, getSource, getSymbols } from '../services/api';
import type {
  AnalyzeResponse,
  DiagramNode,
  FileRecord,
  ImpactResult,
  SourceFile,
  SymbolRecord,
} from '../types';

interface SearchResult {
  key: string;
  label: string;
  sublabel: string;
  kind: 'block' | 'file';
  node?: DiagramNode;
  path?: string;
}

interface WorkspaceProps {
  analysis: AnalyzeResponse;
  analysisId: string;
  onReset: () => void;
}

function MiniLogo() {
  return (
    <svg viewBox="0 0 32 32" className="h-6 w-6 shrink-0" aria-hidden="true">
      <path d="M3.5 3.5h10v10h-10zM18.5 3.5h10v10h-10zM3.5 18.5h10v10h-10z" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-[#2F3437]" />
      <path d="M18.5 18.5h10v10h-10z" fill="currentColor" className="text-[#111111]" />
      <path d="M13.5 8.5h5M8.5 13.5v5M23.5 13.5v5" stroke="currentColor" strokeWidth="1.5" className="text-[#787774]" />
    </svg>
  );
}

function githubUrl(repository: AnalyzeResponse['summary']['repository'], path: string, line?: number): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const anchor = line ? `#L${line}` : '';
  return `${repository.url}/blob/${encodeURIComponent(repository.branch)}/${encoded}${anchor}`;
}

function summarySentences(value: string): string[] {
  return value.split('. ').map((part, index, all) => (index < all.length - 1 && !part.endsWith('.') ? `${part}.` : part));
}

export function Workspace({ analysis, analysisId, onReset }: WorkspaceProps) {
  const { repository, warnings } = analysis.summary;
  const diagram = analysis.diagram;

  const [files, setFiles] = useState<FileRecord[]>([]);
  const [symbols, setSymbols] = useState<SymbolRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataWarning, setDataWarning] = useState<string | null>(null);

  const [selected, setSelected] = useState<DiagramNode | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [source, setSource] = useState<SourceFile | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const [impact, setImpact] = useState<ImpactResult | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [fullSummary, setFullSummary] = useState(false);
  const [leftPanel, setLeftPanel] = useState<'guide' | 'diff' | 'ask' | null>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'guide' : null,
  );
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);
  const [askHighlightIds, setAskHighlightIds] = useState<string[]>([]);
  const [diffHighlight, setDiffHighlight] = useState<{ modifiedIds: string[]; impactedIds: string[] }>({
    modifiedIds: [],
    impactedIds: [],
  });
  const [contributorHighlightIds, setContributorHighlightIds] = useState<string[]>([]);
  const [warningDismissed, setWarningDismissed] = useState(false);
  const [copied, setCopied] = useState<'link' | null>(null);
  const [bragOpen, setBragOpen] = useState(false);
  const [xrayOpen, setXrayOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceRequest = useRef(0);
  const impactRequest = useRef(0);
  const warningText = [dataWarning, ...warnings].filter(Boolean).join(' · ');

  useEffect(() => { setWarningDismissed(false); }, [warningText]);

  async function copyText(value: string, kind: 'link') {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setError('Clipboard access was blocked. Copy the value manually instead.');
    }
  }

  function shareUrl(): string {
    const url = new URL(window.location.href);
    url.searchParams.set('analysis', analysisId);
    return url.toString();
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getFiles(analysisId).then((value) => ({ ok: true as const, value }), () => ({ ok: false as const })),
      getSymbols(analysisId).then((value) => ({ ok: true as const, value }), () => ({ ok: false as const })),
    ]).then(([filesResult, symbolsResult]) => {
      if (cancelled) return;
      setFiles(filesResult.ok ? filesResult.value : []);
      setSymbols(symbolsResult.ok ? symbolsResult.value : []);
      const failed = [!filesResult.ok && 'files', !symbolsResult.ok && 'symbols'].filter(Boolean);
      if (failed.length) setDataWarning(`Could not refresh ${failed.join(' and ')}. Those lists may be empty.`);
      setDataLoading(false);
    });
    return () => { cancelled = true; };
  }, [analysisId]);

  const analyzedPaths = useMemo(() => new Set(files.map((file) => file.path)), [files]);

  const loadSource = useCallback((path: string, symbolId?: string) => {
    const requestId = ++sourceRequest.current;
    setSourceLoading(true);
    setSourceError(null);
    getSource(analysisId, path, symbolId)
      .then((result) => { if (requestId === sourceRequest.current) setSource(result); })
      .catch((caught: unknown) => {
        if (requestId !== sourceRequest.current) return;
        setSource(null);
        const msg = caught instanceof Error ? caught.message : 'Failed to load source.';
        if (/was not analyzed/i.test(msg)) {
          setSourceError('Preview is not available locally for this file type. Use "Open in GitHub" above to read it.');
        } else {
          setSourceError(msg);
        }
      })
      .finally(() => { if (requestId === sourceRequest.current) setSourceLoading(false); });
  }, [analysisId]);

  const clearImpact = useCallback(() => {
    ++impactRequest.current;
    setImpact(null);
    setImpactError(null);
  }, []);

  const selectNode = useCallback((node: DiagramNode) => {
    setSelected(node);
    setDrawerOpen(true);
    const path = node.paths[0] ?? null;
    setActivePath(path);
    clearImpact();
    if (path) loadSource(path);
    else { setSource(null); setSourceError(null); }
  }, [clearImpact, loadSource]);

  const selectFile = useCallback((path: string, symbolId?: string) => {
    const name = path.split('/').pop() ?? path;
    setSelected({ id: `file:${path}`, label: name, description: '', kind: 'group', paths: [path] });
    setDrawerOpen(true);
    setActivePath(path);
    clearImpact();
    loadSource(path, symbolId);
  }, [clearImpact, loadSource]);

  const activeSymbols = useMemo(
    () => symbols.filter((symbol) => symbol.file === activePath),
    [symbols, activePath],
  );

  const walkthroughSteps = useMemo(() => {
    if (diagram.walkthrough && diagram.walkthrough.length > 0) return diagram.walkthrough;
    return diagram.nodes.slice(0, 7).map((node, index) => ({
      id: `fallback-${node.id}`,
      title: node.label,
      explanation: node.description || node.tagline || `Represents ${node.label} in the repository.`,
      nodeIds: [node.id],
      ...(index < Math.min(diagram.nodes.length, 7) - 1 ? { nextLabel: 'connects to' } : {}),
    }));
  }, [diagram]);

  const highlightedNodeIds = useMemo(() => {
    if (leftPanel === 'diff' && contributorHighlightIds.length > 0) {
      return contributorHighlightIds;
    }
    if (leftPanel === 'guide' && activeStepIndex !== null) {
      return walkthroughSteps[activeStepIndex]?.nodeIds ?? [];
    }
    if (leftPanel === 'ask' && askHighlightIds.length > 0) {
      return askHighlightIds;
    }
    return [];
  }, [leftPanel, activeStepIndex, walkthroughSteps, askHighlightIds, contributorHighlightIds]);

  const toggleLeftPanel = useCallback((panel: 'guide' | 'diff' | 'ask') => {
    setLeftPanel((current) => (current === panel ? null : panel));
  }, []);

  const selectNodeById = useCallback((nodeId: string) => {
    const match = diagram.nodes.find((node) => node.id === nodeId);
    if (match) selectNode(match);
  }, [diagram.nodes, selectNode]);

  const searchResults = useMemo<SearchResult[]>(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return [];
    const blocks: SearchResult[] = diagram.nodes
      .filter((node) => `${node.label} ${node.description} ${node.paths.join(' ')}`.toLowerCase().includes(needle))
      .slice(0, 6)
      .map((node) => ({
        key: `node:${node.id}`,
        label: node.label,
        sublabel: node.paths[0] ?? node.kind,
        kind: 'block',
        node,
      }));
    const fileHits: SearchResult[] = files
      .filter((file) => file.path.toLowerCase().includes(needle))
      .slice(0, 6)
      .map((file) => ({
        key: `file:${file.path}`,
        label: file.path.split('/').pop() ?? file.path,
        sublabel: file.path,
        kind: 'file',
        path: file.path,
      }));
    return [...blocks, ...fileHits].slice(0, 10);
  }, [searchQuery, diagram.nodes, files]);

  const navigateResult = (result: SearchResult) => {
    if (result.node) selectNode(result.node);
    else if (result.path) selectFile(result.path);
    setSearchQuery('');
    setSearchOpen(false);
  };

  const runImpact = async () => {
    if (!activePath) return;
    const root = `file:${activePath}`;
    const requestId = ++impactRequest.current;
    setImpactLoading(true);
    setImpactError(null);
    setImpact(null);
    try {
      const result = await getImpact(analysisId, root);
      if (requestId === impactRequest.current) setImpact(result);
    } catch (caught) {
      if (requestId === impactRequest.current) {
        setImpactError(caught instanceof Error ? caught.message : 'Impact analysis failed.');
      }
    } finally {
      if (requestId === impactRequest.current) setImpactLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this analysis? This cannot be undone.')) return;
    try {
      await deleteAnalysis(analysisId);
      onReset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not delete this analysis.');
    }
  };

  const projectBrief = diagram.overview?.trim() || diagram.summary;
  const sentences = summarySentences(projectBrief);
  const shownSummary = fullSummary ? projectBrief : sentences.slice(0, 2).join(' ');
  const linkLine = source?.selection?.startLine;
  const linkPath = activePath ?? selected?.paths[0];
  const link = linkPath ? githubUrl(repository, linkPath, linkLine) : repository.url;
  const symbolCount = activeSymbols.length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F7F6F3] text-[#111111]">
      <header className="relative z-20 flex h-14 shrink-0 items-center gap-3 border-b border-[#EAEAEA] bg-white px-3 sm:px-5">
        <MiniLogo />
        <div className="hidden min-w-0 shrink-0 flex-col sm:flex">
          <span className="truncate text-[13px] font-semibold text-[#111111]">{repository.owner}/{repository.name}</span>
          <span className="font-mono text-[10px] text-[#787774]">Flowchart · {diagram.nodes.length} nodes</span>
        </div>
        <StatusPill tone="neutral">
          <Icon name="branch" className="mr-1 h-3 w-3" /> {repository.branch}
        </StatusPill>
        <StatusPill tone={repository.isPrivate ? 'private' : 'public'}>
          <Icon name={repository.isPrivate ? 'lock' : 'unlock'} className="mr-1 h-3 w-3" />
          {repository.isPrivate ? 'private' : 'public'}
        </StatusPill>

        <div
          className="relative mx-auto w-full min-w-0 max-w-sm"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchOpen(false);
          }}
        >
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9AA1AA]" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => { setSearchQuery(event.target.value); setSearchOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && searchResults[0]) navigateResult(searchResults[0]);
              if (event.key === 'Escape') { setSearchQuery(''); setSearchOpen(false); }
            }}
            placeholder="Search blocks and paths"
            spellCheck={false}
            aria-label="Search blocks and paths"
            className="w-full rounded-md border border-[#EAEAEA] bg-[#FBFBFA] py-1.5 pl-8 pr-3 font-mono text-[11px] text-[#111111] placeholder:text-[#9AA1AA] focus:border-[#111111] focus:bg-white focus:outline-none"
          />
          {searchOpen && searchQuery.trim() && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-md border border-[#EAEAEA] bg-white shadow-[0_4px_16px_rgba(0,0,0,0.06)]">
              {searchResults.length ? searchResults.map((result) => (
                <button
                  key={result.key}
                  type="button"
                  onClick={() => navigateResult(result)}
                  className="flex w-full items-center gap-2 border-b border-[#EAEAEA] px-3 py-2 text-left last:border-0 hover:bg-[#F7F6F3]"
                >
                  <Icon name={result.kind === 'file' ? 'file' : 'layers'} className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#111111]">{result.label}</span>
                  <span className="max-w-[45%] truncate font-mono text-[10px] text-[#787774]">{result.sublabel}</span>
                </button>
              )) : <p className="px-3 py-3 text-xs text-[#787774]">No matching blocks or paths.</p>}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => toggleLeftPanel('guide')}
          title={leftPanel === 'guide' ? 'Hide plain-language guide' : 'Show plain-language guide'}
          aria-pressed={leftPanel === 'guide'}
          aria-label="Toggle plain-language guide"
          className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] ${
            leftPanel === 'guide'
              ? 'border-[#111111] bg-[#111111] text-white'
              : 'border-[#EAEAEA] bg-white text-[#2F3437] hover:bg-[#F7F6F3]'
          }`}
        >
          <Icon name="panelLeft" className={`h-3.5 w-3.5 ${leftPanel === 'guide' ? 'text-white' : 'text-[#787774]'}`} />
          <span className="hidden md:inline">Guide</span>
        </button>
        <button
          type="button"
          onClick={() => toggleLeftPanel('diff')}
          title="Analyze PR or commit blast-radius and contributors"
          aria-pressed={leftPanel === 'diff'}
          aria-label="Toggle PR / Commit Diff"
          className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] ${
            leftPanel === 'diff'
              ? 'border-[#111111] bg-[#111111] text-white'
              : 'border-[#EAEAEA] bg-white text-[#2F3437] hover:bg-[#F7F6F3]'
          }`}
        >
          <Icon name="branch" className={`h-3.5 w-3.5 ${leftPanel === 'diff' ? 'text-white' : 'text-[#787774]'}`} />
          <span className="hidden md:inline">PR Diff</span>
        </button>
        <button
          type="button"
          onClick={() => toggleLeftPanel('ask')}
          title="Ask questions about this codebase"
          aria-pressed={leftPanel === 'ask'}
          aria-label="Toggle Ask the Codebase"
          className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] ${
            leftPanel === 'ask'
              ? 'border-[#111111] bg-[#111111] text-white'
              : 'border-[#EAEAEA] bg-white text-[#2F3437] hover:bg-[#F7F6F3]'
          }`}
        >
          <Icon name="search" className={`h-3.5 w-3.5 ${leftPanel === 'ask' ? 'text-white' : 'text-[#787774]'}`} />
          <span className="hidden md:inline">Ask</span>
        </button>
        <button
          type="button"
          onClick={() => setXrayOpen(true)}
          title="Open Architecture X-Ray (hotspots, coupling, routes, models)"
          aria-label="Open Architecture X-Ray"
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3] active:scale-[0.98]"
        >
          <Icon name="impact" className="h-3.5 w-3.5 text-[#787774]" />
          <span className="hidden md:inline">X-Ray</span>
        </button>
        <button
          type="button"
          onClick={() => setBragOpen(true)}
          title="Generate a short video of this repository"
          aria-label="Generate brag video"
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3] active:scale-[0.98]"
        >
          <Icon name="play" className="h-3.5 w-3.5 text-[#787774]" />
          <span className="hidden lg:inline">Brag</span>
        </button>
        <ExportMenu diagram={diagram} onError={setError} />
        <button
          type="button"
          onClick={() => void copyText(shareUrl(), 'link')}
          disabled={repository.isPrivate}
          title={repository.isPrivate ? 'Private analysis links cannot be shared' : 'Copy a link to this analysis'}
          aria-label="Copy analysis link"
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Icon name="link" className="h-3.5 w-3.5 text-[#787774]" />
          <span className="hidden lg:inline">{copied === 'link' ? 'Copied' : 'Share'}</span>
        </button>
        <button
          type="button"
          onClick={onReset}
          className="flex shrink-0 items-center gap-1.5 rounded-md bg-[#111111] px-3 py-1.5 text-xs font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#2F3437] active:scale-[0.98]"
        >
          <Icon name="plus" className="h-3.5 w-3.5" /> <span className="hidden sm:inline">New analysis</span>
        </button>
        <button
          type="button"
          onClick={handleDelete}
          title="Delete analysis"
          aria-label="Delete analysis"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#EAEAEA] bg-white text-[#787774] transition-colors hover:border-[#F5C6C7] hover:bg-[#FDEBEC] hover:text-[#9F2F2D] active:scale-[0.98]"
        >
          <Icon name="trash" className="h-3.5 w-3.5" />
        </button>
      </header>

      {error && (
        <div className="shrink-0 border-b border-[#EAEAEA] bg-white px-4 py-2">
          <ErrorBanner title="Request failed" message={error} onDismiss={() => setError(null)} />
        </div>
      )}
      {warningText && !warningDismissed && (
        <div className="flex shrink-0 items-center gap-3 border-b border-[#F0E0B2] bg-[#FBF3DB] px-4 py-1.5 text-[11px] text-[#956400]">
          <span className="min-w-0 flex-1 truncate" title={warningText}>{warningText}</span>
          <button
            type="button"
            aria-label="Dismiss warning"
            onClick={() => setWarningDismissed(true)}
            className="shrink-0 text-[#956400]/70 hover:text-[#956400]"
          >
            <Icon name="close" className="h-3 w-3" />
          </button>
        </div>
      )}

      {projectBrief && !leftPanel && (
        <div className="shrink-0 border-b border-[#EAEAEA] bg-[#FBFBFA] px-4 py-2.5 sm:px-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-[#787774]">Project brief</span>
            <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-[#2F3437]" title={projectBrief}>{shownSummary}</p>
            {sentences.length > 2 && (
              <button
                type="button"
                onClick={() => setFullSummary((open) => !open)}
                className="shrink-0 text-[11px] font-medium text-[#111111] underline underline-offset-2 hover:opacity-75"
              >
                {fullSummary ? 'Less' : 'More'}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {leftPanel && (
          <div className="absolute inset-0 z-30 flex lg:static lg:inset-auto lg:z-auto">
            {leftPanel === 'guide' && (
              <WalkthroughPanel
                diagram={diagram}
                activeStepIndex={activeStepIndex}
                onSelectStep={(index) => setActiveStepIndex(index)}
                onInspectNode={(node) => {
                  selectNode(node);
                  if (window.innerWidth < 1024) setLeftPanel(null);
                }}
                onClose={() => setLeftPanel(null)}
              />
            )}
            {leftPanel === 'diff' && (
              <DiffBlastPanel
                analysisId={analysisId}
                repoUrl={repository.url}
                isPrivate={repository.isPrivate}
                diagram={diagram}
                onHighlightDiff={(modifiedIds, impactedIds) => setDiffHighlight({ modifiedIds, impactedIds })}
                onClearDiff={() => setDiffHighlight({ modifiedIds: [], impactedIds: [] })}
                onHighlightContributor={(nodeIds) => setContributorHighlightIds(nodeIds)}
                onSelectFile={(path) => {
                  selectFile(path);
                  if (window.innerWidth < 1024) setLeftPanel(null);
                }}
                onSelectNodeId={(nodeId) => {
                  selectNodeById(nodeId);
                  if (window.innerWidth < 1024) setLeftPanel(null);
                }}
                onClose={() => setLeftPanel(null)}
              />
            )}
            {leftPanel === 'ask' && (
              <AskCodebasePanel
                analysisId={analysisId}
                onHighlightNodes={(nodeIds) => setAskHighlightIds(nodeIds)}
                onSelectFile={(path) => {
                  selectFile(path);
                  if (window.innerWidth < 1024) setLeftPanel(null);
                }}
                onClose={() => setLeftPanel(null)}
              />
            )}
          </div>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          <DiagramCanvas
            diagram={diagram}
            selectedId={selected?.id ?? null}
            highlightedIds={highlightedNodeIds}
            modifiedIds={diffHighlight.modifiedIds}
            impactedIds={diffHighlight.impactedIds}
            onSelectNode={selectNode}
          />
        </main>

        {drawerOpen && selected && (
          <>
            <button
              type="button"
              aria-label="Close details"
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 z-30 bg-black/20 lg:hidden"
            />
            <aside className="absolute inset-y-0 right-0 z-40 flex w-full max-w-[420px] flex-col border-l border-[#EAEAEA] bg-white shadow-[-4px_0_24px_rgba(0,0,0,0.04)] lg:shadow-none">
              <div className="flex shrink-0 items-start gap-3 border-b border-[#EAEAEA] px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#787774]">
                    {selected.group ? `${selected.group} · ${selected.kind}` : selected.kind}
                  </div>
                  <h2 className="mt-0.5 truncate text-[15px] font-semibold text-[#111111]" title={selected.label}>{selected.label}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close details"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#EAEAEA] text-[#787774] transition-colors hover:bg-[#F7F6F3] hover:text-[#111111] active:scale-[0.98]"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto">
                {selected.tagline && (
                  <p className="px-4 pt-3 text-[12px] font-medium text-[#5E6570]">{selected.tagline}</p>
                )}
                {selected.description && (
                  <p className="px-4 py-3 text-[12px] leading-[1.7] text-[#2F3437]">{selected.description}</p>
                )}

                <div className="flex flex-wrap gap-2 border-y border-[#EAEAEA] bg-[#FBFBFA] px-4 py-3">
                  <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#111111] px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#2F3437] active:scale-[0.98]"
                  >
                    Open in GitHub <Icon name="external" className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={runImpact}
                    disabled={!activePath || (!dataLoading && !analyzedPaths.has(activePath)) || impactLoading}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-[11px] font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3] active:scale-[0.98] disabled:opacity-50"
                  >
                    <Icon name="impact" className="h-3 w-3" /> Impact
                  </button>
                  {linkLine && <StatusPill tone="neutral">line {linkLine}</StatusPill>}
                </div>

                <section className="px-4 py-3">
                  <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[#787774]">
                    <span>Files in this block</span>
                    <span>{selected.paths.length}</span>
                  </div>
                  <div className="mt-2 space-y-0.5">
                    {selected.paths.map((path) => (
                      <button
                        key={path}
                        type="button"
                        onClick={() => { setActivePath(path); loadSource(path); clearImpact(); }}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left transition-colors ${
                          path === activePath ? 'bg-[#F7F6F3] font-medium text-[#111111]' : 'text-[#787774] hover:bg-[#FBFBFA] hover:text-[#2F3437]'
                        }`}
                      >
                        <Icon name="file" className="h-3.5 w-3.5 shrink-0 text-[#9AA1AA]" />
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={path}>{path}</span>
                      </button>
                    ))}
                  </div>
                  {dataLoading && <p className="mt-2 text-[10px] text-[#9AA1AA]">Loading file list…</p>}
                </section>

                {symbolCount > 0 && (
                  <section className="border-t border-[#EAEAEA] px-4 py-3">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[#787774]">Symbols in this file · {symbolCount}</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activeSymbols.slice(0, 12).map((symbol) => (
                        <button
                          key={symbol.id}
                          type="button"
                          onClick={() => loadSource(symbol.file, symbol.id)}
                          title={`${symbol.kind} at line ${symbol.location.startLine}`}
                          className="rounded border border-[#EAEAEA] bg-[#FBFBFA] px-2 py-0.5 font-mono text-[10px] text-[#2F3437] transition-colors hover:border-[#D4D3CF] hover:bg-[#F7F6F3]"
                        >
                          {symbol.name}
                        </button>
                      ))}
                      {symbolCount > 12 && <span className="px-1 text-[10px] text-[#9AA1AA]">+{symbolCount - 12} more</span>}
                    </div>
                  </section>
                )}

                <ImpactAnalysisPanel
                  impact={impact}
                  loading={impactLoading}
                  error={impactError}
                  rootLabel={activePath ?? selected.label}
                  onNavigate={(nodeId) => {
                    const path = nodeId.startsWith('file:') ? nodeId.slice(5) : undefined;
                    if (path) { setActivePath(path); loadSource(path); clearImpact(); }
                  }}
                />

                <section className="border-t border-[#EAEAEA]">
                  <div className="h-[340px]">
                    <SourceCodeViewer source={source} loading={sourceLoading} error={sourceError} />
                  </div>
                </section>
              </div>
            </aside>
          </>
        )}
      </div>
      {bragOpen && (
        <BragVideoModal analysis={analysis} onClose={() => setBragOpen(false)} />
      )}
      <RepoXrayModal
        open={xrayOpen}
        onClose={() => setXrayOpen(false)}
        diagram={diagram}
        files={files}
        symbols={symbols}
        onSelectNode={selectNode}
        onSelectFile={selectFile}
      />
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { Icon } from '../components/common/Icons';
import { StatusPill } from '../components/common/StatusPill';
import { SourceCodeViewer } from '../components/editor/SourceCodeViewer';
import { ArchitectureCanvas } from '../components/graph/ArchitectureCanvas';
import { BreadcrumbNavigation, type Crumb } from '../components/explorer/BreadcrumbNavigation';
import { FileExplorer } from '../components/explorer/FileExplorer';
import { ImpactAnalysisPanel } from '../components/explorer/ImpactAnalysisPanel';
import { NodeInspector } from '../components/explorer/NodeInspector';
import { SymbolExplorer } from '../components/explorer/SymbolExplorer';
import { deleteAnalysis, getFiles, getGraph, getImpact, getSource, getSymbols } from '../services/api';
import type {
  AnalysisGraph,
  AnalyzeResponse,
  FileRecord,
  GraphNode as SharedGraphNode,
  ImpactResult,
  Selection,
  SourceFile,
  SymbolRecord,
  ViewMode,
} from '../types';

interface SearchResult {
  key: string;
  label: string;
  sublabel: string;
  kind: 'node' | 'file';
  nodeId?: string;
  file?: string;
}

interface WorkspaceProps {
  analysis: AnalyzeResponse;
  analysisId: string;
  onReset: () => void;
}

function MiniLogo() {
  return (
    <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
      <path d="M3.5 3.5h10v10h-10zM18.5 3.5h10v10h-10zM3.5 18.5h10v10h-10z" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-slate-300" />
      <path d="M18.5 18.5h10v10h-10z" fill="currentColor" className="text-accent" />
      <path d="M13.5 8.5h5M8.5 13.5v5M23.5 13.5v5" stroke="currentColor" strokeWidth="1.5" className="text-accent-dim" />
    </svg>
  );
}

export function Workspace({ analysis, analysisId, onReset }: WorkspaceProps) {
  const { repository, stats, warnings } = analysis.summary;

  const [graph, setGraph] = useState<AnalysisGraph>(analysis.graph);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [symbols, setSymbols] = useState<SymbolRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataWarning, setDataWarning] = useState<string | null>(null);

  const [selection, setSelection] = useState<Selection>(null);
  const [source, setSource] = useState<SourceFile | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('architecture');
  const [impact, setImpact] = useState<ImpactResult | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [highlightIds, setHighlightIds] = useState<Set<string>>(() => new Set());

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'files' | 'symbols'>('files');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [bottomOpen, setBottomOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sourceRequest = useRef(0);
  const impactRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setDataLoading(true);
    setDataWarning(null);
    Promise.all([
      getGraph(analysisId).then((value) => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason })),
      getFiles(analysisId).then((value) => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason })),
      getSymbols(analysisId).then((value) => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason })),
    ]).then(([graphResult, filesResult, symbolsResult]) => {
      if (cancelled) return;
      setGraph(graphResult.ok ? graphResult.value : analysis.graph);
      setFiles(filesResult.ok ? filesResult.value : []);
      setSymbols(symbolsResult.ok ? symbolsResult.value : []);
      const failed = [
        !graphResult.ok && 'graph',
        !filesResult.ok && 'files',
        !symbolsResult.ok && 'symbols',
      ].filter((item): item is string => Boolean(item));
      if (failed.length) {
        setDataWarning(`Could not refresh ${failed.join(', ')}. Those panels may be empty.`);
      }
      setDataLoading(false);
    });
    return () => { cancelled = true; };
  }, [analysisId, analysis.graph]);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);

  const loadSource = useCallback((path: string, symbolId?: string) => {
    const requestId = ++sourceRequest.current;
    setSourceLoading(true);
    setSourceError(null);
    getSource(analysisId, path, symbolId)
      .then((result) => { if (requestId === sourceRequest.current) setSource(result); })
      .catch((caught: unknown) => {
        if (requestId !== sourceRequest.current) return;
        setSource(null);
        setSourceError(caught instanceof Error ? caught.message : 'Failed to load source.');
      })
      .finally(() => { if (requestId === sourceRequest.current) setSourceLoading(false); });
  }, [analysisId]);

  const selectNode = useCallback((nodeId: string, preserveImpact = false) => {
    const node = nodeMap.get(nodeId);
    if (!node) return;
    const file = node.file ?? (node.type === 'file' ? node.path : undefined);
    setSelection({ kind: 'node', id: nodeId, nodeId, file });
    setFocusId(nodeId);
    if (!preserveImpact) {
      ++impactRequest.current; // Invalidate any in-flight impact request.
      setImpact(null);
      setImpactError(null);
      setHighlightIds(new Set());
    }
    if (file) {
      const symbol = symbols.find((candidate) => candidate.file === file && candidate.name === node.name);
      const isSymbolNode = ['function', 'class', 'method', 'database_model', 'api_route'].includes(node.type);
      loadSource(file, isSymbolNode ? node.id : symbol?.id);
    } else {
      setSource(null);
      setSourceError(null);
    }
  }, [nodeMap, symbols, loadSource]);

  const selectFile = useCallback((file: FileRecord) => {
    const node = graph.nodes.find((candidate) => candidate.type === 'file' && candidate.path === file.path);
    setSelection({ kind: 'file', id: file.path, nodeId: node?.id, file: file.path });
    setFocusId(node?.id ?? null);
    ++impactRequest.current;
    setImpact(null);
    setImpactError(null);
    setHighlightIds(new Set());
    loadSource(file.path);
  }, [graph.nodes, loadSource]);

  const selectSymbol = useCallback((symbol: SymbolRecord) => {
    const node = graph.nodes.find((candidate) => candidate.file === symbol.file && candidate.name === symbol.name);
    setSelection({ kind: 'symbol', id: symbol.id, nodeId: node?.id, file: symbol.file });
    setFocusId(node?.id ?? null);
    ++impactRequest.current;
    setImpact(null);
    setImpactError(null);
    setHighlightIds(new Set());
    loadSource(symbol.file, symbol.id);
  }, [graph.nodes, loadSource]);

  const selectedNode = useMemo((): SharedGraphNode | null => {
    if (!selection) return null;
    const existing = selection.nodeId ? nodeMap.get(selection.nodeId) : undefined;
    if (existing) return existing;
    if (selection.kind === 'file' && selection.file) {
      const name = selection.file.split('/').pop() ?? selection.file;
      return { id: `file:${selection.file}`, type: 'file', name, path: selection.file, confidence: 'detected' };
    }
    if (selection.kind === 'symbol') {
      const symbol = symbols.find((candidate) => candidate.id === selection.id);
      if (!symbol) return null;
      return {
        id: symbol.id,
        type: symbol.kind,
        name: symbol.name,
        file: symbol.file,
        location: symbol.location,
        confidence: 'detected',
      };
    }
    return null;
  }, [selection, nodeMap, symbols]);

  const crumbs = useMemo<Crumb[]>(() => {
    const repoNode = graph.nodes.find((node) => node.type === 'repository');
    const result: Crumb[] = [{ label: `${repository.owner}/${repository.name}`, nodeId: repoNode?.id }];
    if (!selectedNode) return result;

    const chain: SharedGraphNode[] = [];
    const visited = new Set<string>();
    let current: SharedGraphNode | undefined = nodeMap.get(selectedNode.id) ?? selectedNode;
    while (current && current.type !== 'repository' && !visited.has(current.id)) {
      visited.add(current.id);
      chain.unshift(current);
      current = current.parentId ? nodeMap.get(current.parentId) : undefined;
    }
    for (const node of chain) {
      const structural = node.type === 'folder' || node.type === 'module' || node.type === 'file';
      if (structural || node.id === selectedNode.id) {
        result.push({
          label: node.name,
          nodeId: nodeMap.has(node.id) ? node.id : undefined,
        });
      }
    }
    return result;
  }, [graph.nodes, nodeMap, repository.owner, repository.name, selectedNode]);

  const handleCrumb = (index: number) => {
    const crumb = crumbs[index];
    if (!crumb) return;
    if (crumb.nodeId && nodeMap.has(crumb.nodeId)) selectNode(crumb.nodeId);
    else if (index === 0) setFocusId(graph.nodes.find((node) => node.type === 'repository')?.id ?? null);
  };

  const searchResults = useMemo<SearchResult[]>(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return [];
    const nodeHits: SearchResult[] = graph.nodes
      .filter((node) => `${node.name} ${node.path ?? ''} ${node.file ?? ''}`.toLowerCase().includes(needle))
      .slice(0, 7)
      .map((node) => ({
        key: node.id,
        label: node.name,
        sublabel: node.path ?? node.file ?? node.type,
        kind: 'node' as const,
        nodeId: node.id,
        file: node.file ?? (node.type === 'file' ? node.path : undefined),
      }));
    const fileHits: SearchResult[] = files
      .filter((file) => file.path.toLowerCase().includes(needle))
      .slice(0, 7)
      .map((file) => ({
        key: `file:${file.path}`,
        label: file.path.split('/').pop() ?? file.path,
        sublabel: file.path,
        kind: 'file' as const,
        file: file.path,
        nodeId: graph.nodes.find((node) => node.type === 'file' && node.path === file.path)?.id,
      }));
    const seen = new Set<string>();
    return [...nodeHits, ...fileHits]
      .filter((result) => {
        const key = result.nodeId ?? result.file ?? result.key;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);
  }, [searchQuery, graph.nodes, files]);

  const searchMatchIds = useMemo(
    () => new Set(searchResults.map((result) => result.nodeId).filter((id): id is string => Boolean(id))),
    [searchResults],
  );

  const navigateResult = (result: SearchResult) => {
    if (result.nodeId && nodeMap.has(result.nodeId)) {
      selectNode(result.nodeId);
    } else if (result.file) {
      const file = files.find((candidate) => candidate.path === result.file);
      if (file) selectFile(file);
    }
    setSearchQuery('');
    setSearchOpen(false);
  };

  const handleEdgeSelect = (edgeId: string) => {
    const edge = graph.edges.find((candidate) => candidate.id === edgeId);
    if (!edge) return;
    selectNode(edge.source);
    setHighlightIds(new Set([edge.source, edge.target]));
  };

  const runImpact = async (nodeId: string) => {
    const requestId = ++impactRequest.current;
    setImpactLoading(true);
    setImpactError(null);
    setImpact(null);
    try {
      const result = await getImpact(analysisId, nodeId);
      if (requestId !== impactRequest.current) return;
      setImpact(result);
      const ids = new Set<string>([
        result.root,
        ...result.direct.map((item) => item.nodeId),
        ...result.indirect.map((item) => item.nodeId),
      ]);
      result.paths.forEach((path) => path.nodes.forEach((id) => ids.add(id)));
      setHighlightIds(ids);
      // Symbol/external nodes only exist in the dependency view.
      if ([...result.direct, ...result.indirect].some((item) => !['file', 'folder', 'module', 'repository'].includes(item.type))) {
        setViewMode('dependencies');
      }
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

  const activeFile = selection?.file;
  const selectedSymbolId = selection?.kind === 'symbol' ? selection.id : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-950">
      <header className="relative z-20 flex h-14 shrink-0 items-center gap-3 border-b border-ink-800 bg-ink-900 px-3 sm:px-4">
        <MiniLogo />
        <div className="hidden min-w-0 shrink-0 flex-col sm:flex">
          <span className="truncate text-[13px] font-medium text-slate-100">{repository.owner}/{repository.name}</span>
          <span className="truncate font-mono text-[10px] text-slate-600">Analysis {analysisId.slice(0, 12)}</span>
        </div>
        <StatusPill tone="neutral" title="Analyzed branch">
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
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-600" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && searchResults[0]) navigateResult(searchResults[0]);
              if (event.key === 'Escape') {
                setSearchQuery('');
                setSearchOpen(false);
              }
            }}
            placeholder="Search nodes and paths"
            spellCheck={false}
            className="w-full rounded-md border border-ink-700 bg-ink-950/70 py-1.5 pl-8 pr-3 font-mono text-[11px] text-slate-300 placeholder:text-slate-600 focus:border-accent/50 focus:outline-none"
          />
          {searchOpen && searchQuery.trim() && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-md border border-ink-700 bg-ink-900 shadow-2xl">
              {searchResults.length ? (
                searchResults.map((result) => (
                  <button
                    key={result.key}
                    type="button"
                    onClick={() => navigateResult(result)}
                    className="flex w-full items-center gap-2 border-b border-ink-800 px-2.5 py-2 text-left last:border-0 hover:bg-ink-800"
                  >
                    <Icon name={result.kind === 'file' ? 'file' : 'layers'} className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-200">{result.label}</span>
                    <span className="max-w-[45%] truncate font-mono text-[10px] text-slate-600">{result.sublabel}</span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-3 text-xs text-slate-600">No matching nodes or paths.</p>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onReset}
          className="flex shrink-0 items-center gap-1.5 rounded border border-ink-700 px-2.5 py-1.5 text-xs text-slate-400 hover:border-ink-600 hover:text-slate-100"
        >
          <Icon name="plus" className="h-3.5 w-3.5" /> <span className="hidden sm:inline">New analysis</span>
        </button>
        <button
          type="button"
          onClick={handleDelete}
          title="Delete analysis"
          aria-label="Delete analysis"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-ink-700 text-slate-500 hover:border-red-500/40 hover:text-red-300"
        >
          <Icon name="trash" className="h-3.5 w-3.5" />
        </button>
      </header>

      {error && (
        <div className="shrink-0 border-b border-red-500/20 px-3 py-2">
          <ErrorBanner title="Request failed" message={error} onDismiss={() => setError(null)} />
        </div>
      )}
      {(dataWarning || warnings.length > 0) && (
        <div className="shrink-0 border-b border-amber-500/15 bg-amber-500/[0.04] px-4 py-1.5 text-[11px] text-amber-200/70">
          {dataWarning ?? warnings.join(' · ')}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close file sidebar"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 z-20 bg-black/50 lg:hidden"
          />
        )}
        <aside
          className={`absolute inset-y-0 left-0 z-30 flex w-[260px] shrink-0 flex-col border-r border-ink-800 bg-ink-900 transition-transform lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="grid shrink-0 grid-cols-2 gap-px border-b border-ink-800 bg-ink-800">
            {[
              { label: 'Files', value: stats.files },
              { label: 'Symbols', value: stats.symbols },
              { label: 'Dependencies', value: stats.dependencies },
              { label: 'External', value: stats.externalDependencies },
            ].map((stat) => (
              <div key={stat.label} className="bg-ink-900 px-3 py-2">
                <div className="font-mono text-sm text-slate-200">{stat.value.toLocaleString()}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-600">{stat.label}</div>
              </div>
            ))}
          </div>
          <div className="flex shrink-0 border-b border-ink-800 px-2 pt-2">
            {(['files', 'symbols'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSidebarTab(tab)}
                className={`-mb-px border-b-2 px-3 pb-2 text-xs font-medium capitalize ${
                  sidebarTab === tab ? 'border-accent text-accent-soft' : 'border-transparent text-slate-500 hover:text-slate-300'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          {sidebarTab === 'files' ? (
            <FileExplorer files={files} selectedPath={activeFile} onSelect={selectFile} loading={dataLoading} />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <SymbolExplorer
                symbols={symbols}
                activeFile={activeFile}
                selectedSymbolId={selectedSymbolId}
                onSelect={selectSymbol}
                loading={dataLoading}
              />
            </div>
          )}
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-ink-800 bg-ink-900 px-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label="Toggle file sidebar"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-ink-700 text-slate-500 hover:text-slate-200 lg:hidden"
            >
              <Icon name="panelLeft" className="h-3.5 w-3.5" />
            </button>
            <div className="flex shrink-0 rounded border border-ink-700 bg-ink-950/70 p-0.5">
              {(['architecture', 'dependencies'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                    viewMode === mode ? 'bg-ink-700 text-accent-soft' : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <div className="mx-1 h-4 w-px shrink-0 bg-ink-700" />
            <div className="min-w-0 flex-1">
              <BreadcrumbNavigation crumbs={crumbs} onCrumb={handleCrumb} />
            </div>
            <button
              type="button"
              onClick={() => setInspectorOpen((open) => !open)}
              aria-label="Toggle inspector"
              title="Toggle inspector"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-ink-700 text-slate-500 hover:text-slate-200 lg:hidden"
            >
              <Icon name="panelRight" className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="relative min-h-0 flex-1">
            <ArchitectureCanvas
              graph={graph}
              viewMode={viewMode}
              onSelect={selectNode}
              onEdgeSelect={handleEdgeSelect}
              selectedId={selectedNode?.id ?? null}
              highlightIds={highlightIds}
              searchMatches={searchMatchIds}
              focusId={focusId}
            />
          </div>

          <div className={`shrink-0 border-t border-ink-800 ${bottomOpen ? 'h-[280px]' : 'h-9'}`}>
            <div className="flex h-full min-h-0">
              {bottomOpen && (
                <div className="hidden w-52 shrink-0 lg:block">
                  <SymbolExplorer
                    symbols={symbols}
                    activeFile={activeFile}
                    selectedSymbolId={selectedSymbolId}
                    onSelect={selectSymbol}
                    loading={dataLoading}
                  />
                </div>
              )}
              <SourceCodeViewer
                source={source}
                loading={sourceLoading}
                error={sourceError}
                collapsed={!bottomOpen}
                onToggleCollapse={() => setBottomOpen((open) => !open)}
              />
            </div>
          </div>
        </main>

        <aside
          className={`absolute inset-y-0 right-0 z-30 w-[320px] shrink-0 flex-col overflow-y-auto border-l border-ink-800 bg-ink-900 lg:static lg:flex lg:translate-x-0 ${
            inspectorOpen ? 'flex translate-x-0' : 'hidden translate-x-full'
          }`}
        >
          <NodeInspector node={selectedNode} graph={graph} onImpact={runImpact} />
          <ImpactAnalysisPanel
            impact={impact}
            loading={impactLoading}
            error={impactError}
            rootLabel={impact ? (nodeMap.get(impact.root)?.name ?? impact.root) : (selectedNode?.name ?? 'No node selected')}
            onNavigate={(nodeId) => {
              setViewMode('dependencies');
              selectNode(nodeId, true);
            }}
          />
        </aside>
      </div>
    </div>
  );
}

import { useEffect, useMemo } from 'react';
import type { DiagramNode, FileRecord, RepoDiagram, SymbolRecord } from '../../types';
import { computeRepoInsights } from '../../utils/repoInsights';
import { Icon } from '../common/Icons';

export interface RepoXrayModalProps {
  open: boolean;
  onClose: () => void;
  diagram: RepoDiagram;
  files: FileRecord[];
  symbols: SymbolRecord[];
  onSelectNode: (node: DiagramNode) => void;
  onSelectFile: (path: string, symbolId?: string) => void;
}

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#2F80ED',
  JavaScript: '#D97706',
  Python: '#0F766E',
  Go: '#0284C7',
  Rust: '#B45309',
  Java: '#C2410C',
  CSS: '#7C3AED',
  SCSS: '#9333EA',
  HTML: '#DC2626',
  JSON: '#6B7280',
  Markdown: '#4B5563',
  YAML: '#059669',
  Shell: '#374151',
  SQL: '#2563EB',
};

const FALLBACK_PALETTE = [
  '#4F46E5',
  '#0891B2',
  '#65A30D',
  '#DB2777',
  '#64748B',
];

function getLanguageColor(language: string, index: number): string {
  return LANGUAGE_COLORS[language] ?? FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
}

function splitPath(filePath: string): { dir: string; name: string } {
  const idx = filePath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: filePath };
  return { dir: filePath.slice(0, idx + 1), name: filePath.slice(idx + 1) };
}

export function RepoXrayModal({
  open,
  onClose,
  diagram,
  files,
  symbols,
  onSelectNode,
  onSelectFile,
}: RepoXrayModalProps) {
  const insights = useMemo(
    () => computeRepoInsights({ diagram, files, symbols }),
    [diagram, files, symbols],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const repoFullName = `${diagram.repository.owner}/${diagram.repository.name}`;

  const handleNodeClick = (node: DiagramNode) => {
    onSelectNode(node);
    onClose();
  };

  const handleFileClick = (path: string, symbolId?: string) => {
    onSelectFile(path, symbolId);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="xray-modal-title"
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#EAEAEA] bg-white shadow-lg"
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-[#EAEAEA] bg-[#F7F6F3] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#DEE1E5] bg-white text-[#1F2328]">
              <Icon name="layers" className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="xray-modal-title"
                  className="text-sm font-semibold tracking-tight text-[#111111]"
                >
                  Architecture X-Ray
                </h2>
                <span className="truncate rounded border border-[#DEE1E5] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#787774]">
                  {repoFullName}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#787774]">
                {insights.totalFiles} files · {insights.totalSymbols} symbols ·{' '}
                {insights.totalNodes} blocks · {insights.totalEdges} edges
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Architecture X-Ray"
            className="rounded-md p-1.5 text-[#787774] transition-colors hover:bg-[#EAEAEA]/70 hover:text-[#111111]"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="grid grid-cols-1 gap-4 overflow-y-auto bg-[#F7F6F3]/40 p-5 md:grid-cols-2">
          {/* Language Mix */}
          <section className="rounded-lg border border-[#EAEAEA] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F2328]">
                Language Mix
              </h3>
              <span className="font-mono text-[11px] text-[#787774]">
                {insights.languages.length}{' '}
                {insights.languages.length === 1 ? 'language' : 'languages'}
              </span>
            </div>

            {insights.languages.length === 0 ? (
              <p className="text-xs text-[#787774]">No analyzed files available.</p>
            ) : (
              <>
                <div className="mb-3 flex h-2 w-full overflow-hidden rounded-full bg-[#F7F6F3]">
                  {insights.languages.map((lang, idx) => (
                    <div
                      key={lang.language}
                      title={`${lang.language}: ${lang.count} files (${lang.percent}%)`}
                      style={{
                        width: `${Math.max(lang.percent, 1)}%`,
                        backgroundColor: getLanguageColor(lang.language, idx),
                      }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {insights.languages.map((lang, idx) => (
                    <span
                      key={lang.language}
                      className="inline-flex items-center gap-1.5 rounded border border-[#EAEAEA] bg-[#F7F6F3] px-2 py-0.5 text-[11px] text-[#1F2328]"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: getLanguageColor(lang.language, idx) }}
                      />
                      <span className="font-medium">{lang.language}</span>
                      <span className="font-mono text-[#787774]">
                        {lang.count} ({lang.percent}%)
                      </span>
                    </span>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Architectural Coupling & Health */}
          <section className="rounded-lg border border-[#EAEAEA] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F2328]">
                Architectural Coupling &amp; Health
              </h3>
              <span className="font-mono text-[11px] text-[#787774]">
                {insights.totalNodes} blocks / {insights.totalEdges} edges
              </span>
            </div>

            {/* Cycles & Orphans */}
            <div className="mb-3 space-y-2">
              {insights.cycles.length === 0 && insights.orphanNodes.length === 0 ? (
                <div className="flex items-center gap-1.5 rounded border border-[#EAEAEA] bg-[#F7F6F3] px-2.5 py-1.5 text-xs text-[#1F2328]">
                  <Icon name="shield" className="h-3.5 w-3.5 text-emerald-600" />
                  <span>No bidirectional cycles or isolated blocks detected.</span>
                </div>
              ) : (
                <>
                  {insights.cycles.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-amber-800">
                        Coupling Cycles ({insights.cycles.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {insights.cycles.map(([a, b], idx) => (
                          <span
                            key={`${a}-${b}-${idx}`}
                            className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-900"
                          >
                            <Icon name="alert" className="h-3 w-3 shrink-0 text-amber-600" />
                            {a === b ? `${a} (self-loop)` : `${a} ↔ ${b}`}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {insights.orphanNodes.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-[#787774]">
                        Isolated Blocks ({insights.orphanNodes.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {insights.orphanNodes.map((node) => (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() => handleNodeClick(node)}
                            className="rounded border border-[#DEE1E5] bg-[#F7F6F3] px-2 py-0.5 font-mono text-[11px] text-[#1F2328] transition-colors hover:border-[#111111] hover:bg-white"
                          >
                            {node.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Top Diagram Hubs */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-[#787774]">
                Top Connected Hubs
              </p>
              {insights.diagramHubs.length === 0 ? (
                <p className="text-xs text-[#787774]">No connected diagram blocks.</p>
              ) : (
                <ul className="space-y-1">
                  {insights.diagramHubs.map(({ node, inDegree, outDegree }) => (
                    <li key={node.id}>
                      <button
                        type="button"
                        onClick={() => handleNodeClick(node)}
                        className="flex w-full items-center justify-between rounded border border-[#EAEAEA] px-2.5 py-1.5 text-left transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
                      >
                        <span className="min-w-0 truncate text-xs font-medium text-[#111111]">
                          {node.label}
                        </span>
                        <span className="ml-2 flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#787774]">
                          <span className="rounded bg-[#F7F6F3] px-1.5 py-0.5">
                            {inDegree} in
                          </span>
                          <span className="rounded bg-[#F7F6F3] px-1.5 py-0.5">
                            {outDegree} out
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Code Hotspots (Top Files) */}
          <section className="rounded-lg border border-[#EAEAEA] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F2328]">
                Code Hotspots (Top Files)
              </h3>
              <span className="font-mono text-[11px] text-[#787774]">
                by imports + symbols
              </span>
            </div>

            {insights.hotspots.length === 0 ? (
              <p className="text-xs text-[#787774]">No file metrics available.</p>
            ) : (
              <ul className="space-y-1.5">
                {insights.hotspots.map((hotspot) => {
                  const { dir, name } = splitPath(hotspot.path);
                  return (
                    <li key={hotspot.path}>
                      <button
                        type="button"
                        onClick={() => handleFileClick(hotspot.path)}
                        className="flex w-full items-center justify-between gap-2 rounded border border-[#EAEAEA] px-2.5 py-1.5 text-left transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-xs font-medium text-[#111111]">
                            {dir && <span className="text-[#787774]">{dir}</span>}
                            {name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#787774]">
                            <span>{hotspot.language}</span>
                            {hotspot.category && (
                              <span className="rounded border border-[#EAEAEA] bg-[#F7F6F3] px-1 py-0 font-mono">
                                {hotspot.category}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#787774]">
                          <span className="rounded bg-[#F7F6F3] px-1.5 py-0.5">
                            {hotspot.symbolCount} sym
                          </span>
                          <span className="rounded bg-[#F7F6F3] px-1.5 py-0.5">
                            {hotspot.importCount} imp
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* API & Data Surface */}
          <section className="rounded-lg border border-[#EAEAEA] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F2328]">
                API &amp; Data Surface
              </h3>
              <span className="font-mono text-[11px] text-[#787774]">
                {insights.routes.length} routes · {insights.models.length} models
              </span>
            </div>

            {insights.routes.length === 0 && insights.models.length === 0 ? (
              <p className="text-xs text-[#787774]">
                No API routes or database models detected.
              </p>
            ) : (
              <div className="max-h-64 space-y-3 overflow-y-auto pr-0.5">
                {insights.routes.length > 0 && (
                  <div>
                    <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#787774]">
                      <Icon name="api" className="h-3.5 w-3.5" />
                      <span>API Routes ({insights.routes.length})</span>
                    </p>
                    <ul className="space-y-1">
                      {insights.routes.map((sym) => (
                        <li key={sym.id}>
                          <button
                            type="button"
                            onClick={() => handleFileClick(sym.file, sym.id)}
                            className="flex w-full items-center justify-between gap-2 rounded border border-[#EAEAEA] px-2.5 py-1.5 text-left transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
                          >
                            <span className="truncate font-mono text-xs font-medium text-[#111111]">
                              {sym.name}
                            </span>
                            <span className="shrink-0 truncate font-mono text-[10px] text-[#787774]">
                              {sym.file}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {insights.models.length > 0 && (
                  <div>
                    <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#787774]">
                      <Icon name="database" className="h-3.5 w-3.5" />
                      <span>Database Models ({insights.models.length})</span>
                    </p>
                    <ul className="space-y-1">
                      {insights.models.map((sym) => (
                        <li key={sym.id}>
                          <button
                            type="button"
                            onClick={() => handleFileClick(sym.file, sym.id)}
                            className="flex w-full items-center justify-between gap-2 rounded border border-[#EAEAEA] px-2.5 py-1.5 text-left transition-colors hover:border-[#DEE1E5] hover:bg-[#F7F6F3]"
                          >
                            <span className="truncate font-mono text-xs font-medium text-[#111111]">
                              {sym.name}
                            </span>
                            <span className="shrink-0 truncate font-mono text-[10px] text-[#787774]">
                              {sym.file}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

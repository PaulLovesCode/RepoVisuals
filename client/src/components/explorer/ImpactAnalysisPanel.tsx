import { ErrorBanner } from '../common/ErrorBanner';
import { Icon } from '../common/Icons';
import { Spinner } from '../common/Spinner';
import { StatusPill } from '../common/StatusPill';
import type { ImpactResult, ImpactedNode } from '../../types';

interface ImpactAnalysisPanelProps {
  impact: ImpactResult | null;
  loading: boolean;
  error: string | null;
  rootLabel: string;
  onNavigate: (nodeId: string) => void;
}

export function ImpactAnalysisPanel({ impact, loading, error, rootLabel, onNavigate }: ImpactAnalysisPanelProps) {
  const indirectByDepth = new Map<number, ImpactedNode[]>();
  if (impact) {
    for (const node of impact.indirect) {
      const group = indirectByDepth.get(node.depth) ?? [];
      group.push(node);
      indirectByDepth.set(node.depth, group);
    }
  }
  const depths = [...indirectByDepth.keys()].sort((a, b) => a - b);

  const renderItem = (item: ImpactedNode) => (
    <button
      key={item.nodeId}
      type="button"
      onClick={() => onNavigate(item.nodeId)}
      title={`${item.name}${item.path ? ` — ${item.path}` : ''}`}
      className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-ink-800"
    >
      <Icon name="file" className="h-3 w-3 shrink-0 text-slate-600" />
      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-300">{item.name}</span>
      <span className="shrink-0 font-mono text-[9px] uppercase text-slate-600">{item.relation.replace(/_/g, ' ')}</span>
    </button>
  );

  return (
    <div className="border-t border-ink-800">
      <div className="flex h-9 items-center gap-2 border-b border-ink-800 px-3.5">
        <Icon name="impact" className="h-3.5 w-3.5 text-accent/70" />
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Impact analysis</span>
      </div>
      <div className="p-3.5">
        {loading && (
          <div className="flex items-center gap-2 py-3 text-xs text-slate-400">
            <Spinner className="h-3.5 w-3.5" /> Tracing reverse dependencies…
          </div>
        )}

        {!loading && error && <ErrorBanner title="Impact analysis failed" message={error} className="text-xs" />}

        {!loading && !error && !impact && (
          <div className="py-2 text-xs leading-relaxed text-slate-600">
            Run impact analysis on a selected node to see files and modules that could be affected by a change.
            Results highlight the graph and list relationship paths.
          </div>
        )}

        {!loading && !error && impact && (
          <>
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <span className="truncate font-mono text-slate-300" title={rootLabel}>{rootLabel}</span>
              <Icon name="arrowRight" className="h-3 w-3 shrink-0 text-slate-600" />
              <StatusPill tone="accent">potential only</StatusPill>
            </div>
            <p className="mt-2 rounded border border-amber-500/20 bg-amber-500/[0.06] px-2 py-1.5 text-[11px] leading-relaxed text-amber-200/70">
              Potential impact only. These are possible relationships, not a guarantee of breakage.
            </p>

            <div className="mt-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-600">Direct dependents · {impact.direct.length}</div>
              {impact.direct.length ? impact.direct.map(renderItem) : <p className="text-[11px] text-slate-600">None detected.</p>}
            </div>

            {depths.map((depth) => (
              <div key={depth} className="mt-3">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-600">Depth {depth} · {indirectByDepth.get(depth)?.length ?? 0}</div>
                {(indirectByDepth.get(depth) ?? []).map(renderItem)}
              </div>
            ))}

            {impact.affectedCategories.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1">
                {impact.affectedCategories.map((category) => (
                  <StatusPill key={category} tone="neutral">{category.replace(/_/g, ' ')}</StatusPill>
                ))}
              </div>
            )}

            {impact.paths.length > 0 && (
              <div className="mt-3 border-t border-ink-800 pt-3">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-600">Relationship paths</div>
                <ul className="space-y-1.5">
                  {impact.paths.slice(0, 12).map((path, index) => (
                    <li key={`${path.from}-${path.to}-${index}`} className="truncate font-mono text-[10px] text-slate-500" title={path.nodes.join(' → ')}>
                      {path.nodes.join(' → ')}
                    </li>
                  ))}
                  {impact.paths.length > 12 && <li className="text-[10px] text-slate-600">+{impact.paths.length - 12} more paths</li>}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

import { Icon } from '../common/Icons';
import { StatusPill } from '../common/StatusPill';
import type { AnalysisGraph, GraphNode } from '../../types';

const categoryColor: Record<string, string> = {
  frontend: 'bg-sky-400',
  backend: 'bg-emerald-400',
  api: 'bg-violet-400/80',
  database: 'bg-amber-400',
  authentication: 'bg-rose-400',
  middleware: 'bg-cyan-400/80',
  services: 'bg-accent',
  configuration: 'bg-slate-400',
  tests: 'bg-teal-400/80',
  other: 'bg-slate-500',
};

function humanize(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}

interface NodeInspectorProps {
  node: GraphNode | null;
  graph: AnalysisGraph;
  onImpact: (nodeId: string) => void;
}

export function NodeInspector({ node, graph, onImpact }: NodeInspectorProps) {
  if (!node) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <Icon name="layers" className="h-6 w-6 text-ink-500" />
        <p className="mt-3 text-sm text-slate-400">Nothing selected</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">Select a node in the graph, a file in the tree, or a symbol to inspect it.</p>
      </div>
    );
  }

  const dependencyRelations = ['imports', 'depends_on', 'calls', 'uses_model', 'defines_route'];
  const incoming = graph.edges.filter(
    (edge) => edge.target === node.id && dependencyRelations.includes(edge.relation),
  );
  const outgoing = graph.edges.filter(
    (edge) => edge.source === node.id && dependencyRelations.includes(edge.relation),
  );
  const dependentNodes = incoming
    .map((edge) => graph.nodes.find((candidate) => candidate.id === edge.source))
    .filter((candidate): candidate is GraphNode => Boolean(candidate));
  const evidence = node.evidence ?? [];

  return (
    <div className="p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words text-sm font-medium text-slate-100">{node.name}</div>
          <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-slate-500">
            {humanize(node.type)}
          </div>
        </div>
        <StatusPill tone={node.confidence === 'detected' ? 'detected' : 'inferred'}>
          {node.confidence}
        </StatusPill>
      </div>

      {node.category && (
        <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
          <span className={`h-1.5 w-1.5 rounded-full ${categoryColor[node.category] ?? 'bg-slate-500'}`} />
          {humanize(node.category)}
        </div>
      )}

      <dl className="mt-3 space-y-1.5 border-t border-ink-800 pt-3 text-xs">
        {node.path && (
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-slate-600">Path</dt>
            <dd className="min-w-0 break-all font-mono text-[11px] text-slate-400">{node.path}</dd>
          </div>
        )}
        {node.file && (
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-slate-600">File</dt>
            <dd className="min-w-0 break-all font-mono text-[11px] text-slate-400">{node.file}</dd>
          </div>
        )}
        {node.location && (
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-slate-600">Location</dt>
            <dd className="font-mono text-[11px] text-slate-400">
              L{node.location.startLine}:{node.location.startColumn} – L{node.location.endLine}:{node.location.endColumn}
            </dd>
          </div>
        )}
        {node.type === 'file' && (
          <>
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-slate-600">Imports</dt>
              <dd className="font-mono text-[11px] text-slate-400">{outgoing.length}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-slate-600">Imported by</dt>
              <dd className="font-mono text-[11px] text-slate-400">{incoming.length}</dd>
            </div>
          </>
        )}
      </dl>

      {node.type === 'external_dependency' && (
        <div className="mt-3 border-t border-ink-800 pt-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-600">
            Dependent files · {dependentNodes.length}
          </div>
          {dependentNodes.length ? (
            <ul className="mt-1.5 space-y-1">
              {dependentNodes.slice(0, 8).map((candidate) => (
                <li key={candidate.id} className="truncate font-mono text-[11px] text-slate-400" title={candidate.path ?? candidate.name}>
                  {candidate.path ?? candidate.name}
                </li>
              ))}
              {dependentNodes.length > 8 && <li className="text-[10px] text-slate-600">+{dependentNodes.length - 8} more</li>}
            </ul>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-600">No dependent files were detected.</p>
          )}
        </div>
      )}

      <div className="mt-3 border-t border-ink-800 pt-3">
        <div className="text-[11px] uppercase tracking-wider text-slate-600">Evidence · {evidence.length}</div>
        {evidence.length ? (
          <ul className="mt-1.5 space-y-2">
            {evidence.map((item, index) => (
              <li key={`${item.kind}-${index}`} className="rounded border border-ink-700 bg-ink-850 px-2 py-1.5">
                <div className="font-mono text-[10px] uppercase tracking-wide text-accent/70">{humanize(item.kind)}</div>
                {item.detail && <div className="mt-1 break-words font-mono text-[11px] text-slate-400">{item.detail}</div>}
                <div className="mt-1 font-mono text-[10px] text-slate-600">
                  {item.file ?? node.file ?? node.path ?? 'unknown file'}
                  {item.range ? `:L${item.range.startLine}` : ''}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[11px] text-slate-600">No supporting evidence recorded.</p>
        )}
      </div>

      <button
        type="button"
        onClick={() => onImpact(node.id)}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded border border-accent/35 bg-accent/10 py-2 text-xs font-medium text-accent-soft hover:bg-accent/20"
      >
        <Icon name="impact" className="h-3.5 w-3.5" />
        Run impact analysis
      </button>
    </div>
  );
}

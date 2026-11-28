import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Icon, type IconName } from '../common/Icons';
import type { ArchitectureCategory, NodeType, RepoFlowNode } from '../../types';

const nodeIcons: Record<NodeType, IconName> = {
  repository: 'repo',
  folder: 'folder',
  module: 'layers',
  file: 'file',
  function: 'code',
  class: 'cube',
  method: 'code',
  database_model: 'database',
  api_route: 'api',
  external_dependency: 'external',
};

const categoryDots: Record<ArchitectureCategory, string> = {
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

export function GraphNode({ id, data, selected }: NodeProps<RepoFlowNode>) {
  const active = selected || data.selected;
  const hasChildren = data.hasChildren;

  return (
    <div
      title={`${data.label}${data.sublabel ? ` — ${data.sublabel}` : ''} · ${data.kind} (${data.confidence})`}
      className={`relative w-[196px] rounded-md border bg-ink-850 px-2.5 py-2 shadow-[0_6px_18px_-12px_rgba(0,0,0,0.9)] transition-[border-color,box-shadow,opacity] duration-150 ${
        data.isImpact
          ? 'border-accent/70 ring-1 ring-accent/40 shadow-[0_0_20px_-6px_rgba(124,156,255,0.6)]'
          : active
            ? 'border-accent/60 bg-ink-800'
            : 'border-ink-600 hover:border-ink-500'
      }`}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-ink-600 bg-ink-800 text-slate-400">
          <Icon name={nodeIcons[data.kind]} className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-200">{data.label}</span>
        {hasChildren && (
          <button
            type="button"
            className="nodrag nopan flex h-5 w-5 shrink-0 items-center justify-center rounded border border-ink-600 bg-ink-800 text-slate-400 hover:border-ink-500 hover:text-slate-200"
            title={data.collapsed ? 'Expand children' : 'Collapse children'}
            aria-label={data.collapsed ? 'Expand children' : 'Collapse children'}
            onClick={(event) => {
              event.stopPropagation();
              data.onToggle(id);
            }}
          >
            <Icon name="chevronDown" className={`h-3 w-3 transition-transform ${data.collapsed ? '-rotate-90' : ''}`} />
          </button>
        )}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        {data.category && (
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${categoryDots[data.category]}`}
            title={data.category}
          />
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500">
          {data.sublabel || data.kind}
        </span>
        <span
          className={`shrink-0 font-mono text-[9px] uppercase tracking-wide ${
            data.confidence === 'detected' ? 'text-emerald-400/70' : 'text-amber-400/70'
          }`}
          title={`${data.confidence} by evidence`}
        >
          {data.confidence === 'detected' ? 'det' : 'inf'}
        </span>
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

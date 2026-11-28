import { useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../common/Icons';
import { Spinner } from '../common/Spinner';
import type { FileRecord } from '../../types';

interface TreeNode {
  name: string;
  path: string;
  children: Map<string, TreeNode>;
  file?: FileRecord;
}

function buildTree(files: FileRecord[]): TreeNode {
  const root: TreeNode = { name: '', path: '', children: new Map() };
  for (const file of files) {
    const parts = file.path.split('/');
    let current = root;
    parts.forEach((part, index) => {
      const path = parts.slice(0, index + 1).join('/');
      let child = current.children.get(part);
      if (!child) {
        child = { name: part, path, children: new Map() };
        current.children.set(part, child);
      }
      current = child;
      if (index === parts.length - 1) current.file = file;
    });
  }
  return root;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface FileExplorerProps {
  files: FileRecord[];
  selectedPath?: string;
  onSelect: (file: FileRecord) => void;
  loading?: boolean;
}

export function FileExplorer({ files, selectedPath, onSelect, loading }: FileExplorerProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? files.filter((file) => file.path.toLowerCase().includes(needle)) : files;
  }, [files, query]);

  const tree = useMemo(() => buildTree(filtered), [filtered]);

  const toggle = (path: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNode = (node: TreeNode, depth: number): ReactNode => {
    const children = [...node.children.values()].sort((a, b) => {
      const aIsFolder = !a.file;
      const bIsFolder = !b.file;
      if (aIsFolder !== bIsFolder) return aIsFolder ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const isFolder = !node.file;
    const isCollapsed = collapsed.has(node.path);

    if (isFolder) {
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => toggle(node.path)}
            title={node.path}
            style={{ paddingLeft: 6 + depth * 12 }}
            className="flex h-7 w-full items-center gap-1.5 rounded text-left text-xs text-slate-400 hover:bg-ink-800 hover:text-slate-200"
          >
            <Icon name={isCollapsed ? 'chevronRight' : 'chevronDown'} className="h-3 w-3 shrink-0 text-slate-600" />
            <Icon name="folder" className="h-3.5 w-3.5 shrink-0 text-accent/60" />
            <span className="truncate">{node.name}</span>
          </button>
          {!isCollapsed && children.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    const file = node.file as FileRecord;
    const active = selectedPath === file.path;
    return (
      <button
        key={node.path}
        type="button"
        onClick={() => onSelect(file)}
        title={`${file.path} · ${formatSize(file.size)} · ${file.symbolCount} symbols`}
        style={{ paddingLeft: 6 + depth * 12 }}
        className={`flex h-7 w-full items-center gap-1.5 rounded text-left text-xs ${
          active ? 'bg-accent/10 text-accent-soft' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'
        }`}
      >
        <span className="w-3 shrink-0" />
        <Icon name="file" className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{node.name}</span>
        <span className="shrink-0 font-mono text-[9px] text-slate-600" title={`${file.symbolCount} symbols`}>
          {formatSize(file.size)} · {file.symbolCount}
        </span>
      </button>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-ink-800 p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">File tree</span>
          <span className="font-mono text-[10px] text-slate-600">{files.length} files</span>
        </div>
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-600" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter paths"
            spellCheck={false}
            className="w-full rounded border border-ink-700 bg-ink-950/70 py-1.5 pl-8 pr-2 font-mono text-[11px] text-slate-300 placeholder:text-slate-600 focus:border-accent/50 focus:outline-none"
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
        {loading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-slate-600">
            {query ? 'No paths match this filter.' : 'No files were extracted from this repository.'}
          </p>
        ) : (
          [...tree.children.values()].map((child) => renderNode(child, 0))
        )}
      </div>
    </div>
  );
}

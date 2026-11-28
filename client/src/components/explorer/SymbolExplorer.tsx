import { Icon } from '../common/Icons';
import { Spinner } from '../common/Spinner';
import type { SymbolRecord } from '../../types';

const kindOrder: SymbolRecord['kind'][] = ['function', 'class', 'method', 'database_model', 'api_route'];

interface SymbolExplorerProps {
  symbols: SymbolRecord[];
  activeFile?: string;
  selectedSymbolId?: string;
  onSelect: (symbol: SymbolRecord) => void;
  loading?: boolean;
}

export function SymbolExplorer({ symbols, activeFile, selectedSymbolId, onSelect, loading }: SymbolExplorerProps) {
  const visible = (activeFile ? symbols.filter((symbol) => symbol.file === activeFile) : symbols)
    .slice()
    .sort((a, b) => a.location.startLine - b.location.startLine);

  return (
    <div className="flex min-h-0 flex-col border-r border-ink-800 bg-ink-900">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-800 px-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Symbols</span>
        <span className="font-mono text-[10px] text-slate-600">{visible.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
        {loading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : visible.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs leading-relaxed text-slate-600">
            {activeFile ? 'No symbols detected in this file.' : 'No symbols have been extracted yet.'}
          </p>
        ) : (
          kindOrder.map((kind) => {
            const group = visible.filter((symbol) => symbol.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind} className="mb-2">
                <div className="px-1.5 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-600">
                  {kind.replace(/_/g, ' ')}s · {group.length}
                </div>
                {group.map((symbol) => {
                  const active = selectedSymbolId === symbol.id;
                  return (
                    <button
                      key={symbol.id}
                      type="button"
                      title={`${symbol.name} — ${symbol.file}:${symbol.location.startLine}`}
                      onClick={() => onSelect(symbol)}
                      className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left ${
                        active ? 'bg-accent/10 text-accent-soft' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'
                      }`}
                    >
                      <Icon name="code" className="h-3 w-3 shrink-0 text-slate-600" />
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{symbol.name}</span>
                      {symbol.exported && <span className="h-1 w-1 shrink-0 rounded-full bg-accent/70" title="Exported" />}
                      <span className="shrink-0 font-mono text-[10px] text-slate-600">L{symbol.location.startLine}</span>
                    </button>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

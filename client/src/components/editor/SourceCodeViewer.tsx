import { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { ErrorBanner } from '../common/ErrorBanner';
import { Icon } from '../common/Icons';
import { Spinner } from '../common/Spinner';
import { StatusPill } from '../common/StatusPill';
import type { SourceFile } from '../../types';

const languageMap: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  typescript: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  javascript: 'javascript',
  py: 'python',
  python: 'python',
  rb: 'ruby',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  cs: 'csharp',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  json: 'json',
  md: 'markdown',
  markdown: 'markdown',
  html: 'html',
  css: 'css',
  scss: 'scss',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  yml: 'plaintext',
  yaml: 'plaintext',
  vue: 'html',
  svelte: 'html',
};

function monacoLanguage(language: string): string {
  return languageMap[language.toLowerCase()] ?? 'plaintext';
}

interface SourceCodeViewerProps {
  source: SourceFile | null;
  loading?: boolean;
  error?: string | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function SourceCodeViewer({ source, loading, error, collapsed, onToggleCollapse }: SourceCodeViewerProps) {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const lineCount = source ? source.content.split('\n').length : 0;

  useEffect(() => {
    const editor = editorRef.current;
    const selection = source?.selection;
    if (!editor || !selection || collapsed) return;
    editor.revealLineInCenter(selection.startLine);
    editor.setPosition({ lineNumber: selection.startLine, column: selection.startColumn });
  }, [source, collapsed]);

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor;
    const selection = source?.selection;
    if (selection) {
      editor.revealLineInCenter(selection.startLine);
      editor.setPosition({ lineNumber: selection.startLine, column: selection.startColumn });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-[#EAEAEA] bg-[#FBFBFA] px-3">
        <Icon name="file" className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#111111]" title={source?.path}>
          {source?.path ?? 'No file open'}
        </span>
        {source && <StatusPill tone="neutral">{source.language}</StatusPill>}
        {source && <span className="shrink-0 font-mono text-[10px] text-[#787774]">{lineCount} lines</span>}
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand source panel' : 'Collapse source panel'}
            aria-label={collapsed ? 'Expand source panel' : 'Collapse source panel'}
            className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#EAEAEA] text-[#787774] hover:bg-[#F7F6F3] hover:text-[#111111]"
          >
            <Icon name="chevronDown" className={`h-3.5 w-3.5 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="relative min-h-0 flex-1">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-[#787774]">
              <Spinner className="h-3.5 w-3.5" /> Loading source…
            </div>
          ) : error ? (
            <div className="p-3"><ErrorBanner title="Source unavailable" message={error} /></div>
          ) : !source ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <Icon name="code" className="h-6 w-6 text-[#9AA1AA]" />
              <p className="mt-3 text-sm text-[#2F3437]">No source open</p>
              <p className="mt-1 text-xs text-[#787774]">Select a file in the tree or a symbol in the graph to read its source.</p>
            </div>
          ) : (
            <Editor
              height="100%"
              theme="vs"
              language={monacoLanguage(source.language)}
              value={source.content}
              onMount={handleMount}
              loading={<div className="flex h-full items-center justify-center text-xs text-slate-500">Loading editor…</div>}
              options={{
                readOnly: true,
                domReadOnly: true,
                minimap: { enabled: false },
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                fontSize: 12,
                lineHeight: 20,
                lineNumbers: 'on',
                smoothScrolling: true,
                scrollBeyondLastLine: false,
                automaticLayout: true,
                renderLineHighlight: 'all',
                padding: { top: 8, bottom: 8 },
                tabSize: 2,
                scrollbar: { verticalScrollbarSize: 9, horizontalScrollbarSize: 9 },
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

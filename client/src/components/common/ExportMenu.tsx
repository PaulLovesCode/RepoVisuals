import { useEffect, useRef, useState } from 'react';
import type { RepoDiagram } from '../../types';
import {
  buildArchitectureMarkdown,
  exportRenderedPng,
  exportRenderedSvg,
} from '../../utils/diagramExport';
import { Icon } from './Icons';

interface ExportMenuProps {
  diagram: RepoDiagram;
  onError: (msg: string) => void;
}

type FeedbackKind = 'Copied' | 'Saved' | null;

/** Compact header dropdown for exporting Mermaid, ARCHITECTURE.md, SVG, and PNG. */
export function ExportMenu({ diagram, onError }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackKind>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  const showFeedback = (kind: Exclude<FeedbackKind, null>) => {
    setFeedback(kind);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setFeedback(null);
      timerRef.current = null;
    }, 1800);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const copyToClipboard = async (text: string, label: string) => {
    setOpen(false);
    try {
      await navigator.clipboard.writeText(text);
      showFeedback('Copied');
    } catch {
      onError(`Could not copy ${label} to the clipboard.`);
    }
  };

  const handleDownloadSvg = () => {
    setOpen(false);
    const svg = document.querySelector<SVGSVGElement>('.diagram-canvas svg');
    const filename = `${diagram.repository.name}-architecture.svg`;
    if (!exportRenderedSvg(svg, filename)) {
      onError('No rendered diagram is available to export as SVG.');
      return;
    }
    showFeedback('Saved');
  };

  const handleDownloadPng = async () => {
    setOpen(false);
    const svg = document.querySelector<SVGSVGElement>('.diagram-canvas svg');
    const filename = `${diagram.repository.name}-architecture.png`;
    const ok = await exportRenderedPng(svg, filename);
    if (!ok) {
      onError('Could not export the rendered diagram as PNG.');
      return;
    }
    showFeedback('Saved');
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Export diagram or ARCHITECTURE.md"
        aria-label="Export diagram or documentation"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex shrink-0 items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3] active:scale-[0.98]"
      >
        <Icon name="download" className="h-3.5 w-3.5 text-[#787774]" />
        <span className="hidden lg:inline">{feedback ?? 'Export'}</span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Export options"
          className="absolute right-0 top-full z-30 mt-1 w-52 overflow-hidden rounded-md border border-[#EAEAEA] bg-white py-1 shadow-[0_4px_16px_rgba(0,0,0,0.06)]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void copyToClipboard(diagram.mermaid, 'Mermaid source')}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
          >
            <Icon name="copy" className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
            <span>Copy Mermaid source</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void copyToClipboard(buildArchitectureMarkdown(diagram), 'ARCHITECTURE.md')}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
          >
            <Icon name="file" className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
            <span>Copy ARCHITECTURE.md</span>
          </button>
          <div className="my-1 border-t border-[#EAEAEA]" />
          <button
            type="button"
            role="menuitem"
            onClick={handleDownloadSvg}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
          >
            <Icon name="download" className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
            <span>Download SVG</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleDownloadPng()}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
          >
            <Icon name="download" className="h-3.5 w-3.5 shrink-0 text-[#787774]" />
            <span>Download PNG</span>
          </button>
        </div>
      )}
    </div>
  );
}

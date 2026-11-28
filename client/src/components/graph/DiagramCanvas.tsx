import { useCallback, useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import type { DiagramNode, RepoDiagram } from '../../types';

let mermaidInitialized = false;

function ensureMermaidInit() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'loose',
    theme: 'base',
    themeVariables: {
      fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif',
      fontSize: '13px',
      lineColor: '#4b5563',
      primaryBorderColor: '#9ca3af',
      edgeLabelBackground: '#ffffff',
      clusterBkg: '#fafaf9',
      clusterBorder: '#e5e7eb',
    },
    flowchart: {
      curve: 'basis',
      padding: 18,
      nodeSpacing: 34,
      rankSpacing: 54,
      htmlLabels: true,
      useMaxWidth: false,
    },
  });
  mermaidInitialized = true;
}

interface DiagramCanvasProps {
  diagram: RepoDiagram;
  selectedId?: string | null;
  onSelectNode: (node: DiagramNode) => void;
}

interface Transform {
  x: number;
  y: number;
  scale: number;
}

export function DiagramCanvas({ diagram, selectedId, onSelectNode }: DiagramCanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [transform, setTransform] = useState<Transform>({ x: 0, y: 0, scale: 1 });

  const fitToView = useCallback(() => {
    const viewport = viewportRef.current;
    const host = svgHostRef.current;
    const svg = host?.querySelector('svg');
    if (!viewport || !svg) return;

    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const vb = svg.viewBox?.baseVal;
    const sw = vb && vb.width > 0 ? vb.width : svg.getBoundingClientRect().width || 800;
    const sh = vb && vb.height > 0 ? vb.height : svg.getBoundingClientRect().height || 600;

    const pad = 56;
    const scale = Math.max(0.25, Math.min(1.15, Math.min((vw - pad) / sw, (vh - pad) / sh)));
    const x = (vw - sw * scale) / 2;
    const y = (vh - sh * scale) / 2;
    setTransform({ x, y, scale });
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!diagram.mermaid.trim() || diagram.nodes.length === 0) {
      setSvgMarkup('');
      setRenderError(null);
      return;
    }

    ensureMermaidInit();
    const renderId = `repovision-mermaid-${Math.random().toString(36).slice(2, 10)}`;

    mermaid
      .render(renderId, diagram.mermaid)
      .then(({ svg }) => {
        if (cancelled) return;
        setSvgMarkup(svg);
        setRenderError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSvgMarkup('');
        setRenderError(err instanceof Error ? err.message : 'Failed to render Mermaid diagram.');
      });

    return () => {
      cancelled = true;
    };
  }, [diagram.mermaid, diagram.nodes.length]);

  useEffect(() => {
    if (!svgMarkup) return;
    const frame = requestAnimationFrame(() => {
      fitToView();
    });
    return () => cancelAnimationFrame(frame);
  }, [svgMarkup, fitToView]);

  useEffect(() => {
    const host = svgHostRef.current;
    if (!host || !svgMarkup) return;

    const selectedIndex = selectedId ? diagram.nodes.findIndex((node) => node.id === selectedId) : -1;
    const nodeElements = host.querySelectorAll<SVGGElement>('.node');
    const cleanups: Array<() => void> = [];

    nodeElements.forEach((el) => {
      const match = el.id.match(/(?:^|-)n(\d+)(?:-|$)/);
      if (!match) return;
      const index = Number(match[1]);
      const targetNode = diagram.nodes[index];
      if (!targetNode) return;

      el.style.cursor = 'pointer';
      const isSelected = index === selectedIndex;
      el.style.filter = isSelected ? 'drop-shadow(0 0 0.45rem rgba(76, 111, 255, 0.55))' : '';

      const onClick = (event: MouseEvent) => {
        if (dragState.current.moved) return;
        event.preventDefault();
        event.stopPropagation();
        onSelectNode(targetNode);
      };

      el.addEventListener('click', onClick);
      cleanups.push(() => el.removeEventListener('click', onClick));
    });

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [svgMarkup, diagram.nodes, selectedId, onSelectNode]);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const viewport = viewportRef.current;
    if (!viewport) return;

    const rect = viewport.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    const factor = event.deltaY < 0 ? 1.12 : 0.89;

    setTransform((prev) => {
      const nextScale = Math.max(0.2, Math.min(2.4, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragState.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      origX: transform.x,
      origY: transform.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    const dx = event.clientX - dragState.current.startX;
    const dy = event.clientY - dragState.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragState.current.moved = true;
    }
    setTransform((prev) => ({
      ...prev,
      x: dragState.current.origX + dx,
      y: dragState.current.origY + dy,
    }));
  };

  const handlePointerUp = () => {
    dragState.current.active = false;
  };

  const zoomBy = (factor: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const cx = viewport.clientWidth / 2;
    const cy = viewport.clientHeight / 2;
    setTransform((prev) => {
      const nextScale = Math.max(0.2, Math.min(2.4, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  };

  return (
    <div className="h-full w-full bg-ink-950 p-2 sm:p-3">
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="diagram-canvas relative h-full w-full cursor-grab overflow-hidden rounded-md border border-[#E4E2DD] bg-[#F7F6F3] active:cursor-grabbing select-none"
        style={{
          backgroundImage: 'radial-gradient(circle, #D8DAD9 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
      >
        {svgMarkup && (
          <div
            ref={svgHostRef}
            className="pointer-events-auto origin-top-left"
            style={{
              transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            }}
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        )}

        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5">
          <span className="w-fit rounded border border-[#DEE1E5] bg-white/95 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-[#5E6570]">
            {diagram.source === 'gemini' ? 'Gemini architecture' : 'Static architecture'}
          </span>
          <span className="w-fit font-mono text-[10px] text-[#8A9099]">
            {diagram.nodes.length} nodes · {diagram.edges.length} relationships · click a node for details
          </span>
        </div>

        <div className="absolute bottom-3 left-3 flex flex-col overflow-hidden rounded border border-[#DEE1E5] bg-white shadow-sm">
          <button
            type="button"
            onClick={() => zoomBy(1.18)}
            className="flex h-7 w-7 items-center justify-center border-b border-[#DEE1E5] text-sm font-medium text-[#5E6570] hover:bg-[#F7F6F3] hover:text-[#1F2328]"
            title="Zoom in"
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.85)}
            className="flex h-7 w-7 items-center justify-center border-b border-[#DEE1E5] text-sm font-medium text-[#5E6570] hover:bg-[#F7F6F3] hover:text-[#1F2328]"
            title="Zoom out"
            aria-label="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={fitToView}
            className="flex h-7 w-7 items-center justify-center text-[10px] font-mono text-[#5E6570] hover:bg-[#F7F6F3] hover:text-[#1F2328]"
            title="Fit to view"
            aria-label="Fit to view"
          >
            Fit
          </button>
        </div>

        {(diagram.nodes.length === 0 || renderError) && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded-md border border-[#DEE1E5] bg-white px-6 py-4 text-center">
              <p className="text-sm text-[#1F2328]">
                {renderError ? 'Diagram render error' : 'No flowchart available'}
              </p>
              <p className="mt-1 text-xs text-[#8A9099]">
                {renderError ?? 'No supported source files were found in this repository.'}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

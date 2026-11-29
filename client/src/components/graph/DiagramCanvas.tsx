import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
      padding: 24,
      nodeSpacing: 70,
      rankSpacing: 100,
      htmlLabels: true,
      useMaxWidth: false,
    },
  });
  mermaidInitialized = true;
}

interface DiagramCanvasProps {
  diagram: RepoDiagram;
  selectedId?: string | null;
  highlightedIds?: string[];
  modifiedIds?: string[];
  impactedIds?: string[];
  onSelectNode: (node: DiagramNode) => void;
}

interface Transform {
  x: number;
  y: number;
  scale: number;
}

interface HoverState {
  node: DiagramNode;
  x: number;
  y: number;
}

interface FlowNeighbor {
  node: DiagramNode;
  edgeLabel: string;
}

interface FlowNeighborhood {
  selectedNode: DiagramNode | null;
  upstream: FlowNeighbor[];
  downstream: FlowNeighbor[];
  upstreamIds: Set<string>;
  downstreamIds: Set<string>;
}

function computeFlowNeighborhood(diagram: RepoDiagram, selectedId?: string | null): FlowNeighborhood {
  const upstream: FlowNeighbor[] = [];
  const downstream: FlowNeighbor[] = [];
  const upstreamIds = new Set<string>();
  const downstreamIds = new Set<string>();

  if (!selectedId) {
    return { selectedNode: null, upstream, downstream, upstreamIds, downstreamIds };
  }

  const nodeById = new Map<string, DiagramNode>();
  for (const node of diagram.nodes) {
    nodeById.set(node.id, node);
  }

  const selectedNode = nodeById.get(selectedId) ?? null;
  if (!selectedNode) {
    return { selectedNode: null, upstream, downstream, upstreamIds, downstreamIds };
  }

  for (const edge of diagram.edges) {
    if (edge.target === selectedId && edge.source !== selectedId) {
      const sourceNode = nodeById.get(edge.source);
      if (sourceNode && !upstreamIds.has(sourceNode.id)) {
        upstreamIds.add(sourceNode.id);
        upstream.push({ node: sourceNode, edgeLabel: edge.label });
      }
    } else if (edge.source === selectedId && edge.target !== selectedId) {
      const targetNode = nodeById.get(edge.target);
      if (targetNode && !downstreamIds.has(targetNode.id)) {
        downstreamIds.add(targetNode.id);
        downstream.push({ node: targetNode, edgeLabel: edge.label });
      }
    }
  }

  return { selectedNode, upstream, downstream, upstreamIds, downstreamIds };
}

function matchEdgeEndpoints(
  el: Element,
  nodes: DiagramNode[],
): { sourceId: string; targetId: string } | null {
  const rawId = el.getAttribute('data-id') ?? el.id ?? '';
  const idMatch = rawId.match(/(?:^|[-_])L[-_]n(\d+)[-_]n(\d+)(?:[-_]|$)/);
  if (idMatch) {
    const sourceNode = nodes[Number(idMatch[1])];
    const targetNode = nodes[Number(idMatch[2])];
    if (sourceNode && targetNode) {
      return { sourceId: sourceNode.id, targetId: targetNode.id };
    }
  }

  let sourceIdx: number | null = null;
  let targetIdx: number | null = null;
  for (const cls of el.classList) {
    const srcMatch = cls.match(/^LS-n(\d+)$/);
    if (srcMatch) sourceIdx = Number(srcMatch[1]);
    const dstMatch = cls.match(/^LE-n(\d+)$/);
    if (dstMatch) targetIdx = Number(dstMatch[1]);
  }

  if (sourceIdx !== null && targetIdx !== null) {
    const sourceNode = nodes[sourceIdx];
    const targetNode = nodes[targetIdx];
    if (sourceNode && targetNode) {
      return { sourceId: sourceNode.id, targetId: targetNode.id };
    }
  }

  return null;
}

export function DiagramCanvas({
  diagram,
  selectedId,
  highlightedIds = [],
  modifiedIds = [],
  impactedIds = [],
  onSelectNode,
}: DiagramCanvasProps) {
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
  const [hover, setHover] = useState<HoverState | null>(null);
  const [focusFlow, setFocusFlow] = useState<boolean>(false);

  const neighborhood = useMemo(
    () => computeFlowNeighborhood(diagram, selectedId),
    [diagram, selectedId],
  );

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
    const highlightedSet = new Set(highlightedIds);
    const modifiedSet = new Set(modifiedIds);
    const impactedSet = new Set(impactedIds);
    const hasHighlight = highlightedSet.size > 0;
    const hasDiffHighlight = !hasHighlight && (modifiedSet.size > 0 || impactedSet.size > 0);
    const isFlowFocused = focusFlow && Boolean(selectedId) && !hasHighlight && !hasDiffHighlight;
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
      const isHighlighted = highlightedSet.has(targetNode.id);
      const isModified = modifiedSet.has(targetNode.id);
      const isImpacted = impactedSet.has(targetNode.id);
      const isUpstream = neighborhood.upstreamIds.has(targetNode.id);
      const isDownstream = neighborhood.downstreamIds.has(targetNode.id);

      el.style.transition = 'opacity 180ms ease, filter 180ms ease';
      if (hasHighlight) {
        el.style.opacity = !isHighlighted && !isSelected ? '0.42' : '1';
        el.style.filter =
          isSelected || isHighlighted
            ? 'drop-shadow(0 0 0.5rem rgba(59, 130, 246, 0.58))'
            : '';
      } else if (hasDiffHighlight) {
        if (isModified) {
          el.style.opacity = '1';
          el.style.filter = 'drop-shadow(0 0 0.55rem rgba(245, 158, 11, 0.85))';
        } else if (isImpacted) {
          el.style.opacity = '1';
          el.style.filter = 'drop-shadow(0 0 0.55rem rgba(239, 68, 68, 0.85))';
        } else {
          el.style.opacity = '0.32';
          el.style.filter = isSelected
            ? 'drop-shadow(0 0 0.5rem rgba(59, 130, 246, 0.58))'
            : '';
        }
      } else if (isFlowFocused) {
        const inNeighborhood = isSelected || isUpstream || isDownstream;
        el.style.opacity = inNeighborhood ? '1' : '0.22';
        if (isSelected) {
          el.style.filter = 'drop-shadow(0 0 0.5rem rgba(59, 130, 246, 0.58))';
        } else if (isUpstream) {
          el.style.filter = 'drop-shadow(0 0 0.35rem rgba(99, 102, 241, 0.45))';
        } else {
          el.style.filter = '';
        }
      } else {
        el.style.opacity = '1';
        el.style.filter = isSelected
          ? 'drop-shadow(0 0 0.5rem rgba(59, 130, 246, 0.58))'
          : '';
      }

      const placeTooltip = (event: MouseEvent) => {
        const rect = viewportRef.current?.getBoundingClientRect();
        if (!rect) return;
        const x = Math.max(8, Math.min(event.clientX - rect.left + 16, rect.width - 296));
        const y = Math.max(8, Math.min(event.clientY - rect.top + 16, rect.height - 176));
        setHover({ node: targetNode, x, y });
      };
      const onEnter = (event: MouseEvent) => {
        if (dragState.current.active) return;
        placeTooltip(event);
      };
      const onMove = (event: MouseEvent) => {
        if (dragState.current.active) return;
        placeTooltip(event);
      };
      const onLeave = () => {
        setHover((prev) => (prev?.node.id === targetNode.id ? null : prev));
      };

      const onClick = (event: MouseEvent) => {
        if (dragState.current.moved) return;
        event.preventDefault();
        event.stopPropagation();
        setHover(null);
        onSelectNode(targetNode);
      };

      el.addEventListener('mouseenter', onEnter);
      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', onLeave);
      el.addEventListener('click', onClick);
      cleanups.push(() => {
        el.removeEventListener('mouseenter', onEnter);
        el.removeEventListener('mousemove', onMove);
        el.removeEventListener('mouseleave', onLeave);
        el.removeEventListener('click', onClick);
      });
    });

    const edgeElements = host.querySelectorAll<SVGElement>('.edgePath, .edgeLabel, path.flowchart-link');
    edgeElements.forEach((el) => {
      const endpoints = matchEdgeEndpoints(el, diagram.nodes);
      if (!endpoints) return;
      el.style.transition = 'opacity 180ms ease';
      if (isFlowFocused && selectedId) {
        const isConnected = endpoints.sourceId === selectedId || endpoints.targetId === selectedId;
        el.style.opacity = isConnected ? '1' : '0.18';
      } else {
        el.style.opacity = '';
      }
    });

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [
    svgMarkup,
    diagram.nodes,
    selectedId,
    highlightedIds,
    modifiedIds,
    impactedIds,
    focusFlow,
    neighborhood.upstreamIds,
    neighborhood.downstreamIds,
    onSelectNode,
  ]);

  // A re-render of the SVG invalidates any tooltip that pointed at the old nodes.
  useEffect(() => {
    setHover(null);
  }, [svgMarkup]);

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
    setHover(null);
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
    <div className="h-full w-full bg-[#F7F6F3]">
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="diagram-canvas relative h-full w-full cursor-grab overflow-hidden bg-[#F7F6F3] active:cursor-grabbing select-none"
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
            {diagram.nodes.length} nodes · {diagram.edges.length} relationships · hover to explain, click for source
          </span>
        </div>

        {hover && (
          <div
            className="pointer-events-none absolute z-30 w-[280px] rounded-md border border-[#DEE1E5] bg-white p-3 shadow-[0_10px_28px_rgba(15,23,42,0.14)]"
            style={{ left: hover.x, top: hover.y }}
            role="tooltip"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[#1F2328]">
                {hover.node.label}
              </span>
              <span className="shrink-0 rounded bg-[#F7F6F3] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-[#787774]">
                {hover.node.kind}
              </span>
            </div>
            {hover.node.tagline && (
              <p className="mt-1 text-[11px] font-medium text-[#5E6570]">{hover.node.tagline}</p>
            )}
            {hover.node.description ? (
              <p className="mt-1.5 text-[11.5px] leading-[1.55] text-[#2F3437]">{hover.node.description}</p>
            ) : (
              <p className="mt-1.5 text-[11.5px] leading-[1.55] text-[#787774]">
                No description was generated for this block.
              </p>
            )}
            {hover.node.paths.length > 0 && (
              <div className="mt-2 border-t border-[#EAEAEA] pt-2">
                <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#9AA1AA]">Files</div>
                <ul className="mt-1 space-y-0.5">
                  {hover.node.paths.slice(0, 4).map((path) => (
                    <li key={path} className="truncate font-mono text-[10px] text-[#787774]" title={path}>
                      {path}
                    </li>
                  ))}
                </ul>
                {hover.node.paths.length > 4 && (
                  <div className="mt-0.5 text-[9px] text-[#9AA1AA]">+{hover.node.paths.length - 4} more</div>
                )}
              </div>
            )}
            <div className="mt-2 text-[10px] text-[#9AA1AA]">Click to open source and impact</div>
          </div>
        )}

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

        {neighborhood.selectedNode && (
          <div
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
            className="pointer-events-auto absolute bottom-3 right-3 z-20 w-72 max-w-xs rounded-md border border-[#DEE1E5] bg-white/95 p-2.5 shadow-sm backdrop-blur-[2px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="min-w-0 truncate text-[12px] font-semibold text-[#1F2328]"
                title={neighborhood.selectedNode.label}
              >
                {neighborhood.selectedNode.label}
              </span>
              <button
                type="button"
                aria-pressed={focusFlow}
                onClick={() => setFocusFlow((prev) => !prev)}
                className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                  focusFlow
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#DEE1E5] bg-white text-[#5E6570] hover:bg-[#F7F6F3] hover:text-[#1F2328]'
                }`}
              >
                Focus flow
              </button>
            </div>

            <div className="mt-2 max-h-48 space-y-2 overflow-y-auto pr-0.5">
              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.12em] text-[#787774]">
                  <span>Upstream</span>
                  <span>{neighborhood.upstream.length}</span>
                </div>
                {neighborhood.upstream.length === 0 ? (
                  <p className="text-[11px] text-[#9AA1AA]">No incoming callers</p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {neighborhood.upstream.map(({ node, edgeLabel }) => (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => onSelectNode(node)}
                        title={`${node.label}${edgeLabel ? ` (${edgeLabel})` : ''}`}
                        className="inline-flex max-w-full items-center gap-1 rounded border border-[#DEE1E5] bg-[#F7F6F3] px-1.5 py-0.5 text-left text-[11px] text-[#1F2328] transition-colors hover:border-[#C5CAD1] hover:bg-[#EAEAEA]"
                      >
                        <span className="truncate font-medium">{node.label}</span>
                        {edgeLabel && (
                          <span className="shrink-0 font-mono text-[9.5px] text-[#787774]">
                            · {edgeLabel}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-[#EAEAEA] pt-1.5">
                <div className="mb-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.12em] text-[#787774]">
                  <span>Downstream</span>
                  <span>{neighborhood.downstream.length}</span>
                </div>
                {neighborhood.downstream.length === 0 ? (
                  <p className="text-[11px] text-[#9AA1AA]">No outgoing dependencies</p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {neighborhood.downstream.map(({ node, edgeLabel }) => (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => onSelectNode(node)}
                        title={`${node.label}${edgeLabel ? ` (${edgeLabel})` : ''}`}
                        className="inline-flex max-w-full items-center gap-1 rounded border border-[#DEE1E5] bg-[#F7F6F3] px-1.5 py-0.5 text-left text-[11px] text-[#1F2328] transition-colors hover:border-[#C5CAD1] hover:bg-[#EAEAEA]"
                      >
                        <span className="truncate font-medium">{node.label}</span>
                        {edgeLabel && (
                          <span className="shrink-0 font-mono text-[9.5px] text-[#787774]">
                            · {edgeLabel}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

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

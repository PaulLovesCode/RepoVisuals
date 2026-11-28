import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type NodeTypes,
} from '@xyflow/react';
import { GraphNode } from './GraphNode';
import type {
  AnalysisGraph,
  ArchitectureCategory,
  EdgeType,
  GraphNode as SharedGraphNode,
  GraphNodeData,
  NodeType,
  RepoFlowNode,
  ViewMode,
} from '../../types';

const columnX: Partial<Record<NodeType, number>> = {
  repository: 0,
  folder: 260,
  module: 260,
  file: 540,
  function: 820,
  class: 820,
  method: 820,
  database_model: 820,
  api_route: 820,
  external_dependency: 820,
};

const rowHeight = 90;

const categoryColor: Record<ArchitectureCategory, string> = {
  frontend: '#38bdf8',
  backend: '#34d399',
  api: '#a78bfa',
  database: '#fbbf24',
  authentication: '#fb7185',
  middleware: '#22d3ee',
  services: '#7c9cff',
  configuration: '#94a3b8',
  tests: '#2dd4bf',
  other: '#64748b',
};

const architectureTypes = new Set<NodeType>(['repository', 'folder', 'module', 'file']);
const dependencyTypes = new Set<NodeType>([
  'file',
  'function',
  'class',
  'method',
  'database_model',
  'api_route',
  'external_dependency',
]);
const architectureEdges = new Set<EdgeType>(['contains', 'depends_on']);
const dependencyEdges = new Set<EdgeType>(['imports', 'exports', 'calls', 'defines_route', 'uses_model', 'depends_on']);

function edgeStroke(relation: EdgeType, highlighted: boolean): string {
  if (highlighted) return '#a8bcff';
  switch (relation) {
    case 'imports':
    case 'depends_on':
      return '#5974c4';
    case 'calls':
      return '#4d9e9c';
    case 'defines_route':
    case 'uses_model':
      return '#a38555';
    default:
      return '#394052';
  }
}

interface ArchitectureCanvasProps {
  graph: AnalysisGraph;
  viewMode: ViewMode;
  onSelect: (nodeId: string) => void;
  onEdgeSelect: (edgeId: string) => void;
  selectedId?: string | null;
  highlightIds?: Set<string>;
  searchMatches?: Set<string>;
  focusId?: string | null;
}

function Canvas({
  graph,
  viewMode,
  onSelect,
  onEdgeSelect,
  selectedId,
  highlightIds,
  searchMatches,
  focusId,
}: ArchitectureCanvasProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const { setCenter, getNode } = useReactFlow<RepoFlowNode, Edge>();

  const toggleNode = useCallback((id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const built = useMemo(() => {
    const parentById = new Map<string, string | undefined>();
    const parentIds = new Set<string>();
    for (const node of graph.nodes) {
      parentById.set(node.id, node.parentId);
      if (node.parentId) parentIds.add(node.parentId);
    }

    const hiddenByCollapse = (node: SharedGraphNode): boolean => {
      // Path prefixes cover nodes parented to a sibling module instead of the folder.
      const parts = (node.path ?? node.file ?? '').split('/').filter(Boolean);
      for (let index = 1; index < parts.length; index += 1) {
        const prefix = parts.slice(0, index).join('/');
        if (collapsed.has(`folder:${prefix}`) || collapsed.has(`module:${prefix}`)) return true;
      }
      let ancestor = parentById.get(node.id);
      const visited = new Set<string>();
      while (ancestor && !visited.has(ancestor)) {
        if (collapsed.has(ancestor)) return true;
        visited.add(ancestor);
        ancestor = parentById.get(ancestor);
      }
      return false;
    };

    // A path can have both a folder and a module node; render only one.
    const modulePaths = new Set(graph.nodes.filter((node) => node.type === 'module').map((node) => node.path));
    const allowedTypes = viewMode === 'architecture' ? architectureTypes : dependencyTypes;
    const visible: SharedGraphNode[] = graph.nodes.filter(
      (node) =>
        allowedTypes.has(node.type) &&
        !(node.type === 'folder' && node.path && modulePaths.has(node.path)) &&
        !hiddenByCollapse(node),
    );
    const visibleIds = new Set(visible.map((node) => node.id));

    // shortcut: deterministic column/row layout, no layout library; columns are fixed by node type.
    const byColumn = new Map<number, SharedGraphNode[]>();
    for (const node of visible) {
      const x = columnX[node.type] ?? 0;
      const group = byColumn.get(x) ?? [];
      group.push(node);
      byColumn.set(x, group);
    }
    const positions = new Map<string, { x: number; y: number }>();
    const columns = [...byColumn.entries()].sort((a, b) => a[0] - b[0]);
    for (const [x, group] of columns) {
      group.sort((a, b) => (a.path ?? a.name).localeCompare(b.path ?? b.name));
      group.forEach((node, index) => positions.set(node.id, { x, y: index * rowHeight + 40 }));
    }

    const flowNodes: RepoFlowNode[] = visible.map((node) => {
      const dimmed = Boolean(highlightIds?.size) && !highlightIds?.has(node.id);
      const isImpact = highlightIds?.has(node.id) ?? false;
      const isMatch = searchMatches?.has(node.id) ?? false;
      const data: GraphNodeData = {
        label: node.name,
        sublabel: node.path ?? node.file ?? '',
        kind: node.type,
        category: node.category,
        confidence: node.confidence,
        selected: node.id === selectedId || isMatch,
        isImpact,
        isMatch,
        collapsed: collapsed.has(node.id),
        hasChildren: parentIds.has(node.id),
        onToggle: toggleNode,
      };
      return {
        id: node.id,
        type: 'repovision',
        position: positions.get(node.id) ?? { x: 0, y: 0 },
        data,
        style: { opacity: dimmed ? 0.26 : 1 },
      };
    });

    const allowedRelations = viewMode === 'architecture' ? architectureEdges : dependencyEdges;
    const flowEdges: Edge[] = graph.edges
      .filter((edge) => allowedRelations.has(edge.relation) && visibleIds.has(edge.source) && visibleIds.has(edge.target))
      .map((edge) => {
        const highlighted = Boolean(highlightIds?.has(edge.source) && highlightIds?.has(edge.target));
        const dimmed = Boolean(highlightIds?.size) && !highlighted;
        const stroke = edgeStroke(edge.relation, highlighted);
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          type: 'smoothstep',
          markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 14, height: 14 },
          style: {
            stroke,
            strokeWidth: highlighted ? 1.8 : 1.1,
            opacity: dimmed ? 0.12 : highlighted ? 0.95 : 0.5,
          },
        };
      });

    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, viewMode, collapsed, highlightIds, searchMatches, selectedId, toggleNode]);

  const [nodes, setNodes, onNodesChange] = useNodesState<RepoFlowNode>(built.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(built.edges);

  useEffect(() => {
    // Keep positions the user dragged when only selection/search changes.
    setNodes((current) => {
      const positions = new Map(current.map((node) => [node.id, node.position]));
      return built.nodes.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position }));
    });
    setEdges(built.edges);
  }, [built, setNodes, setEdges]);

  // Center only when the focus target or view actually changes, not on every search keystroke.
  const lastFocus = useRef('');
  useEffect(() => {
    if (!focusId) return;
    const key = `${viewMode}:${focusId}`;
    if (lastFocus.current === key) return;
    const node = getNode(focusId);
    if (!node) return; // Retry when the nodes for the new view land.
    lastFocus.current = key;
    const width = node.measured?.width ?? 196;
    const height = node.measured?.height ?? 60;
    void setCenter(node.position.x + width / 2, node.position.y + height / 2, { zoom: 1.05, duration: 400 });
  }, [focusId, viewMode, nodes, getNode, setCenter]);

  const handleNodeClick = useCallback(
    (_event: MouseEvent, node: RepoFlowNode) => onSelect(node.id),
    [onSelect],
  );
  const handleEdgeClick = useCallback(
    (_event: MouseEvent, edge: Edge) => onEdgeSelect(edge.id),
    [onEdgeSelect],
  );

  const nodeTypes = useMemo(() => ({ repovision: GraphNode }) as unknown as NodeTypes, []);

  return (
    <div className="relative h-full w-full">
      <ReactFlow<RepoFlowNode, Edge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        nodeTypes={nodeTypes}
        nodesConnectable={false}
        deleteKeyCode={null}
        minZoom={0.2}
        maxZoom={1.8}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        className="bg-ink-950"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#1e222c" />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          pannable
          zoomable
          position="bottom-right"
          maskColor="rgba(8, 9, 12, 0.72)"
          nodeStrokeWidth={0}
          nodeColor={(node) => categoryColor[(node.data as GraphNodeData).category ?? 'other']}
        />
      </ReactFlow>
      {built.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-md border border-ink-700 bg-ink-900/90 px-5 py-4 text-center">
            <p className="text-sm text-slate-300">No nodes in this view</p>
            <p className="mt-1 text-xs text-slate-500">Switch views or expand a collapsed group to see more of the graph.</p>
          </div>
        </div>
      )}
    </div>
  );
}

export function ArchitectureCanvas(props: ArchitectureCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

import type {
  AnalysisGraph,
  ArchitectureCategory,
  ImpactPath,
  ImpactResult,
  ImpactedNode,
} from '../../../shared/graph.types';
import { notFound } from '../types/app.types';

const DEPENDENCY_RELATIONS = new Set(['imports', 'depends_on', 'calls', 'uses_model']);

interface ReverseEdge {
  source: string;
  relation: ImpactedNode['relation'];
}

interface Visit {
  depth: number;
  relation: ImpactedNode['relation'];
  from: string;
}

/** Reverse BFS: who depends on this node, directly and indirectly. */
export function analyzeImpact(graph: AnalysisGraph, nodeId: string, maxDepth = 4): ImpactResult {
  const rootId = graph.nodes.some((node) => node.id === nodeId)
    ? nodeId
    : `file:${nodeId}`;
  if (!graph.nodes.some((node) => node.id === rootId)) {
    throw notFound(`Node "${nodeId}" was not found in this analysis.`);
  }

  const reverse = new Map<string, ReverseEdge[]>();
  for (const edge of graph.edges) {
    if (!DEPENDENCY_RELATIONS.has(edge.relation)) continue;
    const incoming = reverse.get(edge.target) ?? [];
    incoming.push({ source: edge.source, relation: edge.relation });
    reverse.set(edge.target, incoming);
  }

  const visited = new Map<string, Visit>();
  const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;
    for (const incoming of reverse.get(current.id) ?? []) {
      if (incoming.source === rootId || visited.has(incoming.source)) continue;
      visited.set(incoming.source, {
        depth: current.depth + 1,
        relation: incoming.relation,
        from: current.id,
      });
      queue.push({ id: incoming.source, depth: current.depth + 1 });
    }
  }

  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const toImpacted = (id: string, visit: Visit): ImpactedNode => {
    const node = nodeById.get(id);
    return {
      nodeId: id,
      name: node?.name ?? id,
      path: node?.path,
      type: node?.type ?? 'file',
      category: node?.category,
      depth: visit.depth,
      relation: visit.relation,
    };
  };

  const direct: ImpactedNode[] = [];
  const indirect: ImpactedNode[] = [];
  for (const [id, visit] of visited) {
    const impacted = toImpacted(id, visit);
    if (visit.depth === 1) direct.push(impacted);
    else indirect.push(impacted);
  }
  // Stable order: closest first, then by id.
  const byDepth = (a: ImpactedNode, b: ImpactedNode): number => a.depth - b.depth || a.nodeId.localeCompare(b.nodeId);
  direct.sort(byDepth);
  indirect.sort(byDepth);

  const categories: ArchitectureCategory[] = [];
  for (const impacted of [...direct, ...indirect]) {
    if (impacted.category && !categories.includes(impacted.category)) categories.push(impacted.category);
  }

  const paths: ImpactPath[] = [];
  for (const id of visited.keys()) {
    if (paths.length >= 20) break;
    const chain: string[] = [];
    let cursor: string | undefined = id;
    while (cursor) {
      chain.unshift(cursor);
      cursor = visited.get(cursor)?.from;
    }
    paths.push({
      from: rootId,
      to: id,
      nodes: chain,
    });
  }

  return {
    root: rootId,
    direct,
    indirect,
    affectedCategories: categories,
    paths,
    potentialOnly: true,
  };
}

import type {
  ArchitectureCategory,
  DiagramEdge,
  DiagramNode,
  FileRecord,
  RepoDiagram,
  SymbolRecord,
} from '../types';

export interface LanguageStat {
  language: string;
  count: number;
  percent: number;
}

export interface FileHotspot {
  path: string;
  language: string;
  symbolCount: number;
  importCount: number;
  category?: ArchitectureCategory;
}

export interface DiagramHub {
  node: DiagramNode;
  inDegree: number;
  outDegree: number;
}

export interface RepoInsights {
  totalFiles: number;
  totalSymbols: number;
  totalNodes: number;
  totalEdges: number;
  languages: LanguageStat[];
  hotspots: FileHotspot[];
  diagramHubs: DiagramHub[];
  cycles: Array<[string, string]>;
  orphanNodes: DiagramNode[];
  routes: SymbolRecord[];
  models: SymbolRecord[];
}

export interface RepoInsightsInput {
  diagram: RepoDiagram;
  files: FileRecord[];
  symbols: SymbolRecord[];
}

const MAX_HOTSPOTS = 6;
const MAX_HUBS = 5;
const MAX_SURFACE_SYMBOLS = 20;
const MAX_CYCLES = 12;

function computeLanguages(files: FileRecord[]): LanguageStat[] {
  if (files.length === 0) return [];

  const counts = new Map<string, number>();
  for (const file of files) {
    const lang = file.language.trim() || 'Other';
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([language, count]) => ({
      language,
      count,
      percent: Math.round((count / files.length) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language));
}

function computeHotspots(files: FileRecord[]): FileHotspot[] {
  return [...files]
    .sort((a, b) => {
      const scoreDiff = b.importCount + b.symbolCount - (a.importCount + a.symbolCount);
      if (scoreDiff !== 0) return scoreDiff;
      if (b.symbolCount !== a.symbolCount) return b.symbolCount - a.symbolCount;
      return a.path.localeCompare(b.path);
    })
    .slice(0, MAX_HOTSPOTS)
    .map((file) => ({
      path: file.path,
      language: file.language,
      symbolCount: file.symbolCount,
      importCount: file.importCount,
      category: file.category,
    }));
}

interface DegreeRecord {
  inDegree: number;
  outDegree: number;
}

function computeDegrees(
  nodes: DiagramNode[],
  edges: DiagramEdge[],
): Map<string, DegreeRecord> {
  const degrees = new Map<string, DegreeRecord>();
  for (const node of nodes) {
    degrees.set(node.id, { inDegree: 0, outDegree: 0 });
  }

  for (const edge of edges) {
    const src = degrees.get(edge.source);
    if (src) src.outDegree += 1;
    const tgt = degrees.get(edge.target);
    if (tgt) tgt.inDegree += 1;
  }

  return degrees;
}

function computeDiagramHubs(
  nodes: DiagramNode[],
  degrees: Map<string, DegreeRecord>,
): DiagramHub[] {
  return nodes
    .map((node) => {
      const deg = degrees.get(node.id) ?? { inDegree: 0, outDegree: 0 };
      return { node, inDegree: deg.inDegree, outDegree: deg.outDegree };
    })
    .filter((hub) => hub.inDegree + hub.outDegree > 0)
    .sort((a, b) => {
      const totalDiff = b.inDegree + b.outDegree - (a.inDegree + a.outDegree);
      if (totalDiff !== 0) return totalDiff;
      return a.node.label.localeCompare(b.node.label);
    })
    .slice(0, MAX_HUBS);
}

function computeCycles(
  nodes: DiagramNode[],
  edges: DiagramEdge[],
): Array<[string, string]> {
  const labelById = new Map<string, string>(nodes.map((n) => [n.id, n.label]));
  const labelOf = (id: string): string => labelById.get(id) ?? id;

  const adj = new Map<string, Set<string>>();
  for (const edge of edges) {
    let targets = adj.get(edge.source);
    if (!targets) {
      targets = new Set<string>();
      adj.set(edge.source, targets);
    }
    targets.add(edge.target);
  }

  const cycles: Array<[string, string]> = [];
  const seenSelf = new Set<string>();
  const seenPairs = new Set<string>();

  const sortedSources = Array.from(adj.keys()).sort();

  // 1. Self-loops and 2-node bidirectional cycles (A -> B and B -> A)
  for (const src of sortedSources) {
    const targets = adj.get(src);
    if (!targets) continue;

    for (const tgt of Array.from(targets).sort()) {
      if (src === tgt) {
        if (!seenSelf.has(src)) {
          seenSelf.add(src);
          cycles.push([labelOf(src), labelOf(src)]);
        }
        continue;
      }

      if (adj.get(tgt)?.has(src)) {
        const pairKey = src < tgt ? `${src}\0${tgt}` : `${tgt}\0${src}`;
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          const [first, second] = src < tgt ? [src, tgt] : [tgt, src];
          cycles.push([labelOf(first), labelOf(second)]);
        }
      }
    }
  }

  // 2. 3-node directed cycles (A -> B -> C -> A), canonicalized by A < B and A < C
  for (const a of sortedSources) {
    if (cycles.length >= MAX_CYCLES) break;
    const aTargets = adj.get(a);
    if (!aTargets) continue;

    for (const b of Array.from(aTargets).sort()) {
      if (b <= a) continue;
      const bTargets = adj.get(b);
      if (!bTargets) continue;

      for (const c of Array.from(bTargets).sort()) {
        if (c <= a || c === b) continue;
        if (adj.get(c)?.has(a)) {
          cycles.push([labelOf(a), `${labelOf(b)} → ${labelOf(c)}`]);
          if (cycles.length >= MAX_CYCLES) break;
        }
      }
      if (cycles.length >= MAX_CYCLES) break;
    }
  }

  return cycles.slice(0, MAX_CYCLES);
}

function computeOrphanNodes(
  nodes: DiagramNode[],
  degrees: Map<string, DegreeRecord>,
): DiagramNode[] {
  return nodes.filter((node) => {
    if (node.id === 'actor:developer' || node.shape === 'circle') return false;
    const deg = degrees.get(node.id);
    return !deg || (deg.inDegree === 0 && deg.outDegree === 0);
  });
}

/**
 * Pure, deterministic analyzer that derives architectural insights from a
 * repository's diagram, file records, and symbol records.
 */
export function computeRepoInsights({
  diagram,
  files,
  symbols,
}: RepoInsightsInput): RepoInsights {
  const degrees = computeDegrees(diagram.nodes, diagram.edges);

  return {
    totalFiles: files.length,
    totalSymbols: symbols.length,
    totalNodes: diagram.nodes.length,
    totalEdges: diagram.edges.length,
    languages: computeLanguages(files),
    hotspots: computeHotspots(files),
    diagramHubs: computeDiagramHubs(diagram.nodes, degrees),
    cycles: computeCycles(diagram.nodes, diagram.edges),
    orphanNodes: computeOrphanNodes(diagram.nodes, degrees),
    routes: symbols
      .filter((sym) => sym.kind === 'api_route')
      .slice(0, MAX_SURFACE_SYMBOLS),
    models: symbols
      .filter((sym) => sym.kind === 'database_model')
      .slice(0, MAX_SURFACE_SYMBOLS),
  };
}

import type {
  AnalysisGraph,
  DiagramEdge,
  DiagramNode,
  EdgeType,
  RepoDiagram,
  RepositoryRef,
} from '../../../shared/graph.types';
import { analyzeOverview } from '../algorithms/overviewAnalyzer';

const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const TIMEOUT_MS = 90_000;
const MAX_FILES = 140;
const MAX_PAIRS = 320;
const MAX_NODES = 18;
const MAX_EDGES = 32;
const KINDS: DiagramNode['kind'][] = ['entry', 'ui', 'service', 'data', 'config', 'test', 'group'];
const SHAPES: NonNullable<DiagramNode['shape']>[] = ['box', 'rounded', 'cylinder', 'hexagon', 'circle', 'stadium'];
const EDGE_RELATIONS = new Set<EdgeType>(['imports', 'uses_model', 'calls', 'defines_route', 'depends_on']);

type DiagramBody = Omit<RepoDiagram, 'mermaid'>;

interface EvidencePack {
  files: Array<{ path: string; role: string }>;
  treePaths: string[];
  pairs: Array<{ from: string; to: string; relation: string }>;
  routes: string[];
  models: string[];
  externalDeps: string[];
  symbols: string[];
  relations: Map<string, EdgeType>;
}

interface RawNode {
  id?: unknown;
  label?: unknown;
  description?: unknown;
  kind?: unknown;
  group?: unknown;
  shape?: unknown;
  paths?: unknown;
}

interface RawEdge {
  source?: unknown;
  target?: unknown;
  label?: unknown;
  relation?: unknown;
  style?: unknown;
}

interface RawDiagram {
  summary?: unknown;
  nodes?: unknown;
  edges?: unknown;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function buildEvidence(graph: AnalysisGraph, allTreePaths: string[] = []): EvidencePack {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const files = graph.nodes
    .filter((node) => node.type === 'file' && node.path)
    .slice(0, MAX_FILES)
    .map((node) => ({ path: node.path!, role: node.category ?? 'other' }));
  const realPaths = new Set(files.map((file) => file.path));
  const treePaths = allTreePaths.length > 0 ? allTreePaths : files.map((file) => file.path);
  const relationByPair = new Map<string, EdgeType>();

  for (const edge of graph.edges) {
    if (!EDGE_RELATIONS.has(edge.relation)) continue;
    const from = nodes.get(edge.source)?.path ?? nodes.get(edge.source)?.file;
    const to = nodes.get(edge.target)?.path ?? nodes.get(edge.target)?.file;
    if (!from || !to || from === to || !realPaths.has(from) || !realPaths.has(to)) continue;
    relationByPair.set(`${from}|${to}`, edge.relation);
  }

  const pairs = [...relationByPair.entries()]
    .slice(0, MAX_PAIRS)
    .map(([pair, relation]) => {
      const [from, to] = pair.split('|');
      return { from: from!, to: to!, relation };
    });

  const routes = graph.nodes
    .filter((node) => node.type === 'api_route')
    .slice(0, 30)
    .map((node) => `${node.name} in ${node.file ?? 'unknown'}`);

  const models = graph.nodes
    .filter((node) => node.type === 'database_model')
    .slice(0, 30)
    .map((node) => `${node.name} in ${node.file ?? 'unknown'}`);

  const externalDeps = graph.nodes
    .filter((node) => node.type === 'external_dependency')
    .slice(0, 40)
    .map((node) => node.name);

  const symbols = graph.nodes
    .filter((node) => (node.type === 'function' || node.type === 'class') && node.file)
    .slice(0, 60)
    .map((node) => `${node.name} (${node.file})`);

  return { files, treePaths, pairs, routes, models, externalDeps, symbols, relations: relationByPair };
}

async function callGemini(pack: EvidencePack, repository: RepositoryRef): Promise<RawDiagram | null> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;

  const prompt = [
    `Design a GitDiagram-style system architecture flowchart for ${repository.owner}/${repository.name}.`,
    'Ground every file path, route, model, and dependency in the evidence below. Never invent file paths.',
    'Return strict JSON only with this exact schema:',
    '{"summary": string, "nodes": [{"id": string, "label": string, "description": string, "kind": string, "group": string, "shape": string, "paths": string[]}], "edges": [{"source": string, "target": string, "label": string, "relation": string, "style": "solid" | "dashed"}]}',
    '',
    'Architecture & visual rules:',
    `1. Create 10 to ${MAX_NODES} focused, high-detail architectural nodes (break workflows into distinct steps and include key assets, UI templates, stylesheets, databases/vectorstores, model weights, and external APIs from ALL_REPO_PATHS and EXTERNAL_DEPS).`,
    '2. Organize most nodes into 2 to 5 clear domain subgraphs using "group" (e.g. "Document knowledge", "Chat experience", "API & Backend", "Frontend UI", "Data & Vectorstore"). Leave top-level actors (User) or shared external services (LLM / external API) with group "" so they sit cleanly outside subgraphs.',
    '3. Node "label" should be concise and role-driven (<= 34 chars, e.g. "Indexing workflow", "Embedding generation", "Pinecone index", "Chat interface").',
    '4. Node "shape" must be one of: box, rounded, cylinder, hexagon, circle, stadium.',
    '   - Use "cylinder" for databases, vectorstores, or persistent storage.',
    '   - Use "hexagon" for external APIs, LLMs, or third-party services.',
    '   - Use "circle" for User / client actor.',
    '   - Use "rounded" or "box" for workflows, services, UI, and config.',
    '5. Node "kind" must be one of: entry, ui, service, data, config, test, group.',
    '6. Node "paths" must contain exact file paths from FILES (may be [] only for User or an external service/API in EXTERNAL_DEPS).',
    `7. Add 6 to ${MAX_EDGES} meaningful directional edges showing how data, requests, and control flow through the system.`,
    '   - Give every edge a short, descriptive action "label" (2-4 words, e.g. "indexed from", "creates", "writes documents", "chat request", "prompts", "queries", "styled by"). Never use generic "imports ×1".',
    '   - Use "style": "dashed" for secondary/styling/config/async links and "solid" for primary data/request flow.',
    '   - "relation" must be one of: imports, calls, uses_model, defines_route, depends_on.',
    '8. "summary" must be 2 to 4 clear sentences describing the system architecture based on the evidence.',
    '',
    `FILES: ${JSON.stringify(pack.files)}`,
    `ALL_REPO_PATHS: ${JSON.stringify(pack.treePaths)}`,
    `RELATIONSHIPS: ${JSON.stringify(pack.pairs)}`,
    `API_ROUTES: ${JSON.stringify(pack.routes)}`,
    `DATABASE_MODELS: ${JSON.stringify(pack.models)}`,
    `EXTERNAL_DEPS: ${JSON.stringify(pack.externalDeps)}`,
    `KEY_SYMBOLS: ${JSON.stringify(pack.symbols)}`,
  ].join('\n');

  try {
    const response = await fetch(`${ENDPOINT}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: 'You are a principal software architect who produces clean, GitDiagram-style Mermaid architecture JSON grounded in repository evidence.',
            },
          ],
        },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 2500,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`Gemini diagram request failed (${response.status}) for model ${MODEL}`);
      return null;
    }

    const body = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
    };
    const raw = (body.candidates?.[0]?.content?.parts ?? [])
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('');
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    return parsed && typeof parsed === 'object' ? (parsed as RawDiagram) : null;
  } catch (err) {
    console.warn('Gemini diagram error:', err instanceof Error ? err.message : err);
    return null;
  }
}

function validate(
  raw: RawDiagram,
  pack: EvidencePack,
  repository: RepositoryRef,
): DiagramBody | null {
  const realPaths = new Set([...pack.files.map((file) => file.path), ...pack.treePaths]);
  const nodes: DiagramNode[] = [];
  const usedIds = new Set<string>();
  let groundedCount = 0;

  for (const candidate of Array.isArray(raw.nodes) ? raw.nodes : []) {
    if (!candidate || typeof candidate !== 'object') continue;
    const item = candidate as RawNode;
    const paths = Array.isArray(item.paths)
      ? item.paths.filter((path): path is string => typeof path === 'string' && realPaths.has(path))
      : [];
    const shape = SHAPES.includes(item.shape as NonNullable<DiagramNode['shape']>)
      ? (item.shape as NonNullable<DiagramNode['shape']>)
      : 'box';
    const isActorOrExternal = shape === 'circle' || shape === 'hexagon';
    const id = text(item.id, 64).replace(/[^a-zA-Z0-9_:-]/g, '_');

    if ((!paths.length && !isActorOrExternal) || !id || usedIds.has(id) || nodes.length >= MAX_NODES) {
      continue;
    }
    if (paths.length > 0) groundedCount += 1;
    usedIds.add(id);

    const group = text(item.group, 42);
    nodes.push({
      id,
      label: text(item.label, 52) || (paths[0]?.split('/').pop() ?? id),
      description: text(item.description, 320),
      kind: KINDS.includes(item.kind as DiagramNode['kind']) ? (item.kind as DiagramNode['kind']) : 'group',
      ...(group ? { group } : {}),
      shape,
      paths,
    });
  }

  if (groundedCount === 0 || nodes.length === 0) return null;

  const edges: DiagramEdge[] = [];
  const usedEdges = new Set<string>();
  for (const candidate of Array.isArray(raw.edges) ? raw.edges : []) {
    if (!candidate || typeof candidate !== 'object' || edges.length >= MAX_EDGES) continue;
    const item = candidate as RawEdge;
    const source = text(item.source, 64).replace(/[^a-zA-Z0-9_:-]/g, '_');
    const target = text(item.target, 64).replace(/[^a-zA-Z0-9_:-]/g, '_');
    if (!usedIds.has(source) || !usedIds.has(target) || source === target) continue;

    const sourceNode = nodes.find((node) => node.id === source)!;
    const targetNode = nodes.find((node) => node.id === target)!;
    const matchedRelation = sourceNode.paths
      .flatMap((from) => targetNode.paths.map((to) => pack.relations.get(`${from}|${to}`)))
      .find((relation): relation is EdgeType => Boolean(relation));

    const rawRel = text(item.relation, 32) as EdgeType;
    const relation: EdgeType = matchedRelation ?? (EDGE_RELATIONS.has(rawRel) ? rawRel : 'calls');
    const label = text(item.label, 36) || (relation === 'uses_model' ? 'uses model' : relation);

    const key = `${source}|${target}`;
    if (usedEdges.has(key)) continue;
    usedEdges.add(key);
    edges.push({
      source,
      target,
      label,
      relation,
      style: item.style === 'dashed' ? 'dashed' : 'solid',
    });
  }

  return {
    repository,
    summary: text(raw.summary, 1200),
    source: 'gemini',
    nodes,
    edges,
  };
}

function groupForCategory(category?: string, name?: string): string {
  const lower = (name ?? '').toLowerCase();
  if (category === 'frontend' || lower.includes('front') || lower.includes('ui')) return 'Client & Interface';
  if (category === 'api' || category === 'authentication' || category === 'middleware' || lower.includes('api')) {
    return 'API & Routing';
  }
  if (category === 'database' || lower.includes('vector') || lower.includes('db') || lower.includes('store')) {
    return 'Data & Storage';
  }
  if (category === 'configuration' || lower.includes('config')) return 'Configuration';
  return 'Core Pipeline & Services';
}

function shapeForCategory(category?: string, name?: string): NonNullable<DiagramNode['shape']> {
  const lower = (name ?? '').toLowerCase();
  if (category === 'database' || lower.includes('vector') || lower.includes('db') || lower.includes('store')) {
    return 'cylinder';
  }
  if (category === 'frontend' || category === 'api') return 'rounded';
  if (category === 'configuration') return 'stadium';
  return 'box';
}

/** Deterministic fallback: grouped architectural layers with semantic shapes and inferred flow. */
function staticDiagram(graph: AnalysisGraph, repository: RepositoryRef): DiagramBody {
  const overview = analyzeOverview(graph);
  const nodes: DiagramNode[] = overview.components
    .slice(0, MAX_NODES - 2)
    .filter((component) => component.files.length > 0)
    .map((component) => {
      const sampleNames = component.files
        .slice(0, 3)
        .map((file) => file.split('/').pop())
        .filter(Boolean)
        .join(', ');
      return {
        id: component.id,
        label: component.name,
        description: `${component.fileCount} file${component.fileCount === 1 ? '' : 's'} including ${sampleNames}.`,
        kind:
          component.category === 'database'
            ? 'data'
            : component.category === 'configuration'
              ? 'config'
              : component.category === 'frontend'
                ? 'ui'
                : 'service',
        group: groupForCategory(component.category, component.name),
        shape: shapeForCategory(component.category, component.name),
        paths: component.files,
      };
    });

  const topExternal = overview.externalDependencies.slice(0, 3).map((dep) => dep.name);
  if (topExternal.length > 0) {
    nodes.push({
      id: 'ext:packages',
      label: topExternal.join(', '),
      description: `Key external dependencies used across the repository (${overview.externalDependencies.length} total).`,
      kind: 'group',
      shape: 'hexagon',
      paths: [],
    });
  }

  const ids = new Set(nodes.map((node) => node.id));
  const usedEdges = new Set<string>();
  const edges: DiagramEdge[] = [];

  for (const relationship of overview.relationships) {
    if (!ids.has(relationship.source) || !ids.has(relationship.target)) continue;
    const key = `${relationship.source}|${relationship.target}`;
    if (usedEdges.has(key)) continue;
    usedEdges.add(key);
    edges.push({
      source: relationship.source,
      target: relationship.target,
      label: relationship.relation === 'uses_model' ? 'uses model' : relationship.relation,
      relation: relationship.relation,
      style: 'solid',
    });
  }

  // Connect isolated architectural layers so static fallback still shows end-to-end flow.
  const findByGroup = (group: string) => nodes.filter((node) => node.group === group);
  const uiNodes = findByGroup('Client & Interface');
  const apiNodes = findByGroup('API & Routing');
  const coreNodes = findByGroup('Core Pipeline & Services');
  const dataNodes = findByGroup('Data & Storage');
  const cfgNodes = findByGroup('Configuration');

  const connectIfMissing = (src: DiagramNode | undefined, dst: DiagramNode | undefined, label: string, dashed = false) => {
    if (!src || !dst || src.id === dst.id) return;
    const key = `${src.id}|${dst.id}`;
    if (usedEdges.has(key)) return;
    usedEdges.add(key);
    edges.push({ source: src.id, target: dst.id, label, relation: 'calls', style: dashed ? 'dashed' : 'solid' });
  };

  for (const ui of uiNodes) connectIfMissing(ui, apiNodes[0] ?? coreNodes[0], 'requests');
  for (const api of apiNodes) connectIfMissing(api, coreNodes[0] ?? dataNodes[0], 'dispatches to');
  for (const core of coreNodes) {
    if (dataNodes[0] && !edges.some((e) => e.source === core.id)) {
      connectIfMissing(core, dataNodes[0], 'reads / writes');
    }
  }
  for (const cfg of cfgNodes) {
    if (coreNodes[0] && !edges.some((e) => e.source === cfg.id)) {
      connectIfMissing(cfg, coreNodes[0], 'configures', true);
    }
  }
  if (ids.has('ext:packages') && (coreNodes[0] ?? apiNodes[0])) {
    connectIfMissing(coreNodes[0] ?? apiNodes[0], nodes.find((n) => n.id === 'ext:packages'), 'integrates with', true);
  }

  return {
    repository,
    summary: overview.summary,
    source: 'static',
    nodes,
    edges: edges.slice(0, MAX_EDGES),
  };
}

function mermaidText(value: string, max: number): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/["\\<>`]/g, '').trim().slice(0, max);
}

const PALETTE = [
  'fill:#ffe4e6,stroke:#f43f5e,stroke-width:1.5px,color:#881337',
  'fill:#d1fae5,stroke:#10b981,stroke-width:1.5px,color:#064e3b',
  'fill:#fef3c7,stroke:#f59e0b,stroke-width:1.5px,color:#78350f',
  'fill:#dbeafe,stroke:#3b82f6,stroke-width:1.5px,color:#1e3a8a',
  'fill:#ede9fe,stroke:#8b5cf6,stroke-width:1.5px,color:#4c1d95',
];

function nodeDefinition(safeId: string, node: DiagramNode): string {
  const title = mermaidText(node.label, 48) || 'block';
  const fileName = node.paths[0]?.split('/').pop();
  const display = fileName && !title.toLowerCase().includes(fileName.toLowerCase())
    ? `${title}<br/>[${mermaidText(fileName, 28)}]`
    : title;

  switch (node.shape) {
    case 'circle':
      return `${safeId}(("${title}"))`;
    case 'cylinder':
      return `${safeId}[("${display}")]`;
    case 'hexagon':
      return `${safeId}{{"${display}"}}`;
    case 'stadium':
      return `${safeId}(["${display}"])`;
    case 'rounded':
      return `${safeId}("${display}")`;
    default:
      return `${safeId}["${display}"]`;
  }
}

/** Compile the validated diagram to GitDiagram-style Mermaid with subgraphs, shapes, and colors. */
function compileMermaid(diagram: DiagramBody): string {
  const lines = ['flowchart TD'];
  const ids = new Map<string, string>();
  const { branch, url } = diagram.repository;

  const groups = new Map<string, Array<{ node: DiagramNode; safeId: string }>>();
  const ungrouped: Array<{ node: DiagramNode; safeId: string }> = [];

  diagram.nodes.forEach((node, index) => {
    const safeId = `n${index}`;
    ids.set(node.id, safeId);
    if (node.group) {
      const list = groups.get(node.group) ?? [];
      list.push({ node, safeId });
      groups.set(node.group, list);
    } else {
      ungrouped.push({ node, safeId });
    }
  });

  PALETTE.forEach((style, index) => {
    lines.push(`  classDef tone${index} ${style}`);
  });
  lines.push('  classDef actor fill:#dbeafe,stroke:#3b82f6,stroke-width:1.5px,color:#1e3a8a');
  lines.push('  classDef external fill:#e0e7ff,stroke:#6366f1,stroke-width:1.5px,color:#312e81');

  let groupIdx = 0;
  for (const [groupName, items] of groups.entries()) {
    const sgId = `sg${groupIdx}`;
    const toneClass = `tone${groupIdx % PALETTE.length}`;
    lines.push(`  subgraph ${sgId}["${mermaidText(groupName, 40)}"]`);
    for (const { node, safeId } of items) {
      lines.push(`    ${nodeDefinition(safeId, node)}`);
      lines.push(`    class ${safeId} ${toneClass}`);
    }
    lines.push('  end');
    lines.push(`  style ${sgId} fill:#fafaf9,stroke:#e5e7eb,stroke-width:1px,color:#374151`);
    groupIdx += 1;
  }

  for (const { node, safeId } of ungrouped) {
    lines.push(`  ${nodeDefinition(safeId, node)}`);
    if (node.shape === 'circle') {
      lines.push(`  class ${safeId} actor`);
    } else if (node.shape === 'hexagon') {
      lines.push(`  class ${safeId} external`);
    } else {
      lines.push(`  class ${safeId} tone${groupIdx % PALETTE.length}`);
    }
  }

  for (const edge of diagram.edges) {
    const source = ids.get(edge.source);
    const target = ids.get(edge.target);
    if (!source || !target) continue;
    const arrow = edge.style === 'dashed' ? '-.->' : '-->';
    const edgeLabel = mermaidText(edge.label, 32) || 'calls';
    lines.push(`  ${source} ${arrow}|"${edgeLabel}"| ${target}`);
  }

  diagram.nodes.forEach((node, index) => {
    const safeId = `n${index}`;
    const path = node.paths[0];
    if (path) {
      const encoded = path.split('/').map(encodeURIComponent).join('/');
      lines.push(
        `  click ${safeId} href "${url}/blob/${encodeURIComponent(branch)}/${encoded}" "Open in GitHub"`,
      );
    }
  });

  return lines.join('\n');
}

/**
 * Build the flowchart once per analysis. Gemini may name and group things, but
 * every file path is checked against the parsed graph before it is returned.
 */
export async function buildDiagram(
  graph: AnalysisGraph,
  repository: RepositoryRef,
  allTreePaths: string[] = [],
): Promise<RepoDiagram> {
  const evidence = buildEvidence(graph, allTreePaths);
  const raw = await callGemini(evidence, repository);
  const body = (raw && validate(raw, evidence, repository)) || staticDiagram(graph, repository);
  return { ...body, mermaid: compileMermaid(body) };
}

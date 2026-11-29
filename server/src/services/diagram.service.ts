import type {
  AnalysisGraph,
  DiagramEdge,
  DiagramNode,
  DiagramStep,
  EdgeType,
  OverviewComponent,
  RepoDiagram,
  RepositoryRef,
} from '../../../shared/graph.types';
import { analyzeOverview } from '../algorithms/overviewAnalyzer';

const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const TIMEOUT_MS = 45_000;
const MAX_GEMINI_ATTEMPTS = 2;
const MAX_FILES = 140;
const MAX_PAIRS = 320;
const MAX_NODES = 18;
const MAX_EDGES = 32;
const MAX_WALKTHROUGH_STEPS = 8;
const KINDS: DiagramNode['kind'][] = ['entry', 'ui', 'service', 'data', 'config', 'test', 'group'];
const SHAPES: NonNullable<DiagramNode['shape']>[] = ['box', 'rounded', 'cylinder', 'hexagon', 'circle', 'stadium'];
const EDGE_RELATIONS = new Set<EdgeType>(['imports', 'uses_model', 'calls', 'defines_route', 'depends_on']);

type DiagramBody = Omit<RepoDiagram, 'mermaid'>;

export interface EvidencePack {
  files: Array<{ path: string; role: string }>;
  treePaths: string[];
  folderSummary: string[];
  pairs: Array<{ from: string; to: string; relation: string }>;
  routes: string[];
  models: string[];
  externalDeps: string[];
  symbols: string[];
  relations: Map<string, EdgeType>;
  readme: string;
}

interface RawNode {
  id?: unknown;
  label?: unknown;
  tagline?: unknown;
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

interface RawStep {
  id?: unknown;
  title?: unknown;
  explanation?: unknown;
  nodeIds?: unknown;
  nextLabel?: unknown;
}

interface RawDiagram {
  summary?: unknown;
  overview?: unknown;
  walkthrough?: unknown;
  nodes?: unknown;
  edges?: unknown;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Pick files evenly across top-level folders so no single folder crowds out the rest of the repo. */
function sampleBalancedFiles(
  allFiles: Array<{ path: string; role: string }>,
  limit: number,
): Array<{ path: string; role: string }> {
  if (allFiles.length <= limit) return allFiles;
  const byRoot = new Map<string, Array<{ path: string; role: string }>>();
  for (const file of allFiles) {
    const root = file.path.includes('/') ? file.path.split('/')[0]! : '.';
    const bucket = byRoot.get(root) ?? [];
    bucket.push(file);
    byRoot.set(root, bucket);
  }
  const buckets = [...byRoot.values()];
  const sampled: Array<{ path: string; role: string }> = [];
  let index = 0;
  while (sampled.length < limit && buckets.some((bucket) => index < bucket.length)) {
    for (const bucket of buckets) {
      if (index < bucket.length && sampled.length < limit) {
        sampled.push(bucket[index]!);
      }
    }
    index += 1;
  }
  return sampled;
}

function summarizeFolders(paths: string[]): string[] {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const parts = path.split('/').filter(Boolean);
    const label = parts.length <= 1 ? '(repo root)' : parts.slice(0, Math.min(2, parts.length - 1)).join('/');
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 20)
    .map(([folder, count]) => `${folder} (${count} file${count === 1 ? '' : 's'})`);
}

export function buildEvidence(graph: AnalysisGraph, allTreePaths: string[] = [], readme = ''): EvidencePack {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const allAnalyzedFiles = graph.nodes
    .filter((node) => node.type === 'file' && node.path)
    .map((node) => ({ path: node.path!, role: node.category ?? 'other' }));
  const files = sampleBalancedFiles(allAnalyzedFiles, MAX_FILES);
  const realPaths = new Set(allAnalyzedFiles.map((file) => file.path));
  const treePaths = allTreePaths.length > 0 ? allTreePaths : files.map((file) => file.path);
  const folderSummary = summarizeFolders(treePaths);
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

  return {
    files,
    treePaths,
    folderSummary,
    pairs,
    routes,
    models,
    externalDeps,
    symbols,
    relations: relationByPair,
    readme,
  };
}

async function callGemini(pack: EvidencePack, repository: RepositoryRef): Promise<RawDiagram | null> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;

  const prompt = [
    `Explain the entire ${repository.owner}/${repository.name} repository in a GitDiagram-style flowchart AND a step-by-step developer walkthrough using simple human language.`,
    'Write as if onboarding a new teammate over coffee: clear, plain everyday English, zero unnecessary jargon. Ground every file path, route, model, and dependency in the evidence below. Never invent file paths.',
    'Return strict JSON only with this exact schema:',
    '{"summary": string, "overview": string, "walkthrough": [{"id": string, "title": string, "explanation": string, "nodeIds": string[], "nextLabel": string}], "nodes": [{"id": string, "label": string, "tagline": string, "description": string, "kind": string, "group": string, "shape": string, "paths": string[]}], "edges": [{"source": string, "target": string, "label": string, "relation": string, "style": "solid" | "dashed"}]}',
    '',
    'Plain-language explanation rules (most important):',
    '- "overview": 4 to 6 plain-language sentences explaining what this project IS, what problem it solves, who uses it, and how the whole repo works end-to-end. Use the README as the primary source of truth, backed by the folder and file evidence. Never invent features not supported by the evidence.',
    '- "summary": 2 to 3 short, crisp sentences summarizing how the main parts of the repository connect.',
    '- "walkthrough": An ordered list of 4 to 7 steps that walk a developer through the ENTIRE repo from start to finish in flowchart style ("First X happens -> Then Y processes it -> Then Z saves or displays it").',
    '  * Each step "title" should be short and action-oriented (e.g. "User opens the app and submits a link", "Server fetches and parses source files").',
    '  * Each step "explanation" must be 1 to 3 sentences in simple human language explaining what happens in that stage and why it exists.',
    '  * "nodeIds" must reference 1 to 3 node "id" values from "nodes" that handle this step.',
    '  * "nextLabel" is a short 2 to 5 word connecting phrase leading to the next step (e.g. "sends the request to", "hands the parsed graph to"). Leave "" on the final step.',
    '',
    'Flowchart visual rules (GitDiagram style):',
    `1. Create 8 to ${MAX_NODES} clear, balanced architectural blocks covering the whole repository (entry points, UI/CLI, routes/controllers, core logic, storage/models, configuration/build, and key external services from ALL_REPO_PATHS and EXTERNAL_DEPS).`,
    '2. Organize most nodes into 2 to 5 clean, domain-specific subgraphs using "group" (e.g. "Agent harnesses", "Engineering support", "Web Interface", "Data & Storage"). Leave top-level actors (User / Developer) or external services with group "" so they sit cleanly outside subgraphs.',
    '3. Node "label" should be concise and role-driven (<= 32 chars, e.g. "Package entry", "PI extension", "Repo analyzer"). Do NOT include the filename in "label" because the renderer automatically displays [filename] from paths[0] underneath.',
    '3a. Node "tagline" MUST be 4 to 8 simple human words summarizing what this box does (shown in the hover tooltip, e.g. "Lets users paste a GitHub link", "Reads files and builds the graph").',
    '3b. Node "description" must be 1 to 2 plain-language sentences explaining what this block does and why it matters to someone new to the repo. Do not just list file names.',
    '4. Always include a "Developer" or "User" actor node (shape: "circle", group: "", paths: []) at the top of the flow, connected to the main entry point or agent.',
    '   Node "shape" must be one of: box, rounded, cylinder, hexagon, circle, stadium.',
    '   - Use "cylinder" for databases, caches, stores, or persistent storage.',
    '   - Use "hexagon" for external APIs, LLMs, or third-party services.',
    '   - Use "circle" for User / Developer / Agent actors.',
    '   - Use "stadium" for configuration, scripts, or entry triggers.',
    '   - Use "rounded" or "box" for UI, routes, workflows, and services.',
    '5. Node "kind" must be one of: entry, ui, service, data, config, test, group.',
    '6. Node "paths" must contain exact file paths from FILES or ALL_REPO_PATHS (may be [] only for User/Developer/Agent actors or external services).',
    `7. Add 6 to ${MAX_EDGES} meaningful directional edges showing a clear top-down hierarchy from actor -> entry/orchestrator -> domain modules -> storage/external.`,
    '   - Give every edge a specific, plain-English action "label" (2-3 words, e.g. "describes goal", "loads bootstrap", "re-exports", "injects at startup", "uses skill", "persists in"). Never use generic "imports", "calls", or "leads into".',
    '   - Use "style": "dashed" for configuration, styling, or secondary links and "solid" for primary flow.',
    '   - "relation" must be one of: imports, calls, uses_model, defines_route, depends_on.',
    '',
    `README (author's own description of the project):\n${pack.readme || '(no README available; rely on folder, file, and symbol evidence only)'}`,
    '',
    `FOLDER_OVERVIEW: ${JSON.stringify(pack.folderSummary)}`,
    `FILES: ${JSON.stringify(pack.files)}`,
    `ALL_REPO_PATHS: ${JSON.stringify(pack.treePaths)}`,
    `RELATIONSHIPS: ${JSON.stringify(pack.pairs)}`,
    `API_ROUTES: ${JSON.stringify(pack.routes)}`,
    `DATABASE_MODELS: ${JSON.stringify(pack.models)}`,
    `EXTERNAL_DEPS: ${JSON.stringify(pack.externalDeps)}`,
    `KEY_SYMBOLS: ${JSON.stringify(pack.symbols)}`,
  ].join('\n');

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [
        {
          text: 'You are a principal software architect who explains entire repositories to fellow developers in simple, crystal-clear human language and GitDiagram-style Mermaid flowcharts grounded strictly in repository evidence.',
        },
      ],
    },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 3500,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  // Gemini occasionally answers 503/429 under load. One short retry avoids
  // needlessly falling back to the static diagram.
  for (let attempt = 1; attempt <= MAX_GEMINI_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(`${ENDPOINT}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        console.warn(`Gemini diagram request failed (${response.status}) for model ${MODEL}`);
        const transient = response.status === 429 || response.status >= 500;
        if (transient && attempt < MAX_GEMINI_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
          continue;
        }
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
      if (attempt < MAX_GEMINI_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
        continue;
      }
      return null;
    }
  }
  return null;
}

function buildStaticWalkthrough(nodes: DiagramNode[], edges: DiagramEdge[]): DiagramStep[] {
  const rankForNode = (node: DiagramNode): number => {
    if (node.shape === 'circle') return 0;
    if (node.kind === 'entry' || node.kind === 'ui') return 1;
    if (node.group === 'API & Routing') return 2;
    if (node.kind === 'service') return 3;
    if (node.kind === 'data') return 4;
    if (node.kind === 'config') return 5;
    if (node.kind === 'test') return 6;
    if (node.shape === 'hexagon') return 7;
    return 3;
  };

  const ordered = [...nodes]
    .sort((a, b) => rankForNode(a) - rankForNode(b))
    .slice(0, MAX_WALKTHROUGH_STEPS);

  return ordered.map((node, index) => {
    const next = ordered[index + 1];
    const directEdge = next
      ? edges.find((edge) => edge.source === node.id && edge.target === next.id)
      : undefined;
    const anyOutgoing = edges.find((edge) => edge.source === node.id);
    const nextLabel = next
      ? directEdge?.label ?? anyOutgoing?.label ?? (next.kind === 'data' ? 'persists in' : next.kind === 'config' ? 'reads config from' : 'hands off to')
      : undefined;
    const detail = node.description || node.tagline || `Handles the ${node.label.toLowerCase()} part of the codebase.`;

    return {
      id: `step${index + 1}`,
      title: node.label,
      explanation: detail,
      nodeIds: [node.id],
      ...(nextLabel ? { nextLabel } : {}),
    };
  });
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
    const tagline = text(item.tagline, 90);
    nodes.push({
      id,
      label: text(item.label, 52) || (paths[0]?.split('/').pop() ?? id),
      ...(tagline ? { tagline } : {}),
      description: text(item.description, 360),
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
    const label = text(item.label, 40) || (relation === 'uses_model' ? 'uses model' : relation);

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

  const parsedSteps: DiagramStep[] = [];
  for (const candidate of Array.isArray(raw.walkthrough) ? raw.walkthrough : []) {
    if (!candidate || typeof candidate !== 'object' || parsedSteps.length >= MAX_WALKTHROUGH_STEPS) continue;
    const item = candidate as RawStep;
    const title = text(item.title, 80);
    const explanation = text(item.explanation, 420);
    if (!title || !explanation) continue;
    const nodeIds = Array.isArray(item.nodeIds)
      ? item.nodeIds
          .map((id) => text(id, 64).replace(/[^a-zA-Z0-9_:-]/g, '_'))
          .filter((id) => usedIds.has(id))
      : [];
    const nextLabel = text(item.nextLabel, 48);
    parsedSteps.push({
      id: text(item.id, 32) || `step${parsedSteps.length + 1}`,
      title,
      explanation,
      nodeIds,
      ...(nextLabel ? { nextLabel } : {}),
    });
  }

  const walkthrough = parsedSteps.length >= 2 ? parsedSteps : buildStaticWalkthrough(nodes, edges);

  return {
    repository,
    summary: text(raw.summary, 1200),
    overview: text(raw.overview, 1800) || text(raw.summary, 1200),
    walkthrough,
    source: 'gemini',
    nodes,
    edges,
  };
}

function groupForCategory(category?: string, name?: string, firstPath?: string): string {
  const lower = (name ?? '').toLowerCase();
  const pathLower = (firstPath ?? '').toLowerCase();
  if (category === 'frontend' || lower.includes('front') || lower.includes('ui')) return 'Client & Interface';
  if (category === 'api' || category === 'authentication' || category === 'middleware' || lower.includes('api')) {
    return 'API & Routing';
  }
  if (category === 'database' || lower.includes('vector') || lower.includes('db') || lower.includes('store')) {
    return 'Data & Storage';
  }
  if (category === 'configuration' || lower.includes('config')) return 'Build & Config';
  if (category === 'tests' || lower.includes('test') || lower.includes('spec')) return 'Testing';
  if (category === 'services' || lower.includes('service') || lower.includes('logic')) return 'Core Services';
  if (lower.includes('root') || /^(index|main|app|server)\./.test(pathLower.split('/').pop() ?? '')) {
    return 'Entry Points';
  }
  if (/^(extensions|plugins|adapters|integrations|hooks)\b/.test(pathLower) || lower.includes('extension') || lower.includes('plugin')) {
    return 'Plugins & Extensions';
  }
  if (/^(skills|prompts|agents|commands)\b/.test(pathLower) || lower.includes('skill') || lower.includes('agent')) {
    return 'Skills & Workflows';
  }
  if (/^(scripts|bin|tools)\b/.test(pathLower)) return 'Scripts & Tooling';
  if (/^(docs|examples)\b/.test(pathLower)) return 'Docs & Examples';
  return 'Application Logic';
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

const categoryRole: Partial<Record<NonNullable<OverviewComponent['category']>, string>> = {
  frontend: 'screens and interactive UI that users see',
  backend: 'server-side request handling and orchestration',
  api: 'HTTP endpoints and route handlers',
  database: 'data models and persistent storage',
  authentication: 'sign-in, tokens, and permission checks',
  middleware: 'request validation and shared filters',
  services: 'core business logic and workflows',
  configuration: 'app settings, startup wiring, and build config',
  tests: 'automated checks that verify behavior',
  other: 'application code and shared helpers',
};

const categoryTagline: Partial<Record<NonNullable<OverviewComponent['category']>, string>> = {
  frontend: 'Screens and UI users interact with',
  backend: 'Runs server logic and coordinates work',
  api: 'Receives requests and routes them',
  database: 'Defines data models and storage',
  authentication: 'Checks who is signed in',
  middleware: 'Validates and filters requests',
  services: 'Core business logic and workflows',
  configuration: 'App setup and environment config',
  tests: 'Verifies code works as expected',
  other: 'Core application code and helpers',
};

function describeComponent(component: OverviewComponent, sampleNames: string): string {
  const files = `${component.fileCount} file${component.fileCount === 1 ? '' : 's'}`;
  const role = component.category ? categoryRole[component.category] : undefined;
  const lead = role
    ? `Handles the ${role} across ${files}.`
    : `Groups ${files} for the ${component.name.toLowerCase()} area of the project.`;
  const examples = sampleNames ? ` Key files here include ${sampleNames}.` : '';
  return `${lead}${examples}`;
}

function plainEdgeLabel(relation: EdgeType, sourceKind?: string, targetKind?: string): string {
  // More specific, action-verb labels like GitDiagram
  if (relation === 'uses_model') return 'reads & writes';
  if (relation === 'defines_route') return 'exposes endpoints in';
  if (relation === 'depends_on') return 'depends on';
  if (relation === 'calls') {
    if (targetKind === 'data') return 'persists data in';
    if (sourceKind === 'ui' || sourceKind === 'entry') return 'sends requests to';
    return 'delegates to';
  }
  // 'imports'
  if (sourceKind === 'entry' && targetKind === 'service') return 'loads and runs';
  if (sourceKind === 'config') return 'configures';
  if (targetKind === 'data') return 'queries';
  return 're-exports from';
}

/** Pull the first meaningful prose paragraph out of a README, skipping badges and headings. */
function firstReadmeParagraph(readme: string): string {
  for (const block of readme.split(/\n\s*\n/)) {
    const text = block
      .split('\n')
      .filter((line) => {
        const trimmed = line.trim();
        return (
          trimmed.length > 0 &&
          !trimmed.startsWith('#') &&
          !trimmed.startsWith('>') &&
          !trimmed.startsWith('```') &&
          !trimmed.startsWith('|') &&
          !trimmed.startsWith('---') &&
          !/^https?:\/\//.test(trimmed)
        );
      })
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length < 80) continue;
    if (text.length <= 600) return text;
    const cut = text.slice(0, 600);
    const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return lastStop > 200 ? cut.slice(0, lastStop + 1) : `${cut.trimEnd()}…`;
  }
  return '';
}

/** Templated overview for the no-AI path. Uses the README when available. */
function staticOverview(
  overview: ReturnType<typeof analyzeOverview>,
  repository: RepositoryRef,
  readme: string,
  fileCount: number,
  symbolCount: number,
): string {
  const { owner, name } = repository;
  const areas = overview.components
    .slice(0, 3)
    .map((component) => `${component.name} (${component.fileCount} file${component.fileCount === 1 ? '' : 's'})`)
    .join(', ');
  const readmeLead = firstReadmeParagraph(readme);
  const parts: string[] = [];

  if (readmeLead) {
    parts.push(readmeLead.endsWith('.') ? readmeLead : `${readmeLead}.`);
  } else {
    parts.push(
      `${owner}/${name} is a source repository with ${fileCount} analyzed file${fileCount === 1 ? '' : 's'} and ${symbolCount} symbols.`,
    );
  }
  if (areas) parts.push(`The codebase is organized around ${areas}.`);
  if (overview.externalDependencies.length) {
    const deps = overview.externalDependencies.slice(0, 4).map((dep) => dep.name).join(', ');
    parts.push(`It builds on libraries such as ${deps}.`);
  }
  parts.push(
    readmeLead
      ? 'This explanation combines the project README with static file and import evidence; it does not claim runtime behaviour.'
      : 'This explanation is derived from static file and import evidence; it does not claim runtime behaviour.',
  );
  return parts.join(' ');
}

/** Deterministic fallback: grouped architectural layers with semantic shapes and inferred flow. */
function staticDiagram(graph: AnalysisGraph, repository: RepositoryRef, readme = ''): DiagramBody {
  const overview = analyzeOverview(graph);
  const fileCount = graph.nodes.filter((node) => node.type === 'file').length;
  const symbolCount = graph.nodes.filter((node) =>
    ['function', 'class', 'method', 'database_model', 'api_route'].includes(node.type),
  ).length;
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
        label: component.id === 'dir:root' ? 'Package entry' : component.name,
        tagline:
          (component.category && categoryTagline[component.category]) ||
          `${component.fileCount} file${component.fileCount === 1 ? '' : 's'} in ${component.name.toLowerCase()}`,
        description: describeComponent(component, sampleNames),
        kind:
          component.category === 'database'
            ? 'data'
            : component.category === 'configuration'
              ? 'config'
              : component.category === 'frontend'
                ? 'ui'
                : component.category === 'tests'
                  ? 'test'
                  : component.id === 'dir:root'
                    ? 'entry'
                    : 'service',
        group: groupForCategory(component.category, component.name, component.files[0]),
        shape: shapeForCategory(component.category, component.name),
        paths: component.files,
      };
    });

  const topExternal = overview.externalDependencies.slice(0, 3).map((dep) => dep.name);
  if (topExternal.length > 0) {
    nodes.push({
      id: 'ext:packages',
      label: topExternal.join(', '),
      tagline: `${overview.externalDependencies.length} third-party libraries used`,
      description: `Third-party packages the codebase relies on, including ${topExternal.join(', ')} (${overview.externalDependencies.length} total).`,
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
    const srcNode = nodes.find((n) => n.id === relationship.source);
    const dstNode = nodes.find((n) => n.id === relationship.target);
    edges.push({
      source: relationship.source,
      target: relationship.target,
      label: plainEdgeLabel(relationship.relation, srcNode?.kind, dstNode?.kind),
      relation: relationship.relation,
      style: 'solid',
    });
  }

  // Connect isolated architectural layers so static fallback still shows end-to-end flow.
  const findByGroup = (group: string) => nodes.filter((node) => node.group === group);
  const entryNodes = findByGroup('Entry Points');
  const uiNodes = findByGroup('Client & Interface');
  const apiNodes = findByGroup('API & Routing');
  const pluginNodes = findByGroup('Plugins & Extensions');
  const skillNodes = findByGroup('Skills & Workflows');
  const coreNodes = [...findByGroup('Application Logic'), ...findByGroup('Core Services')];
  const dataNodes = findByGroup('Data & Storage');
  const cfgNodes = findByGroup('Build & Config');
  const scriptNodes = findByGroup('Scripts & Tooling');
  const testNodes = findByGroup('Testing');

  // Add a Developer actor at the top like GitDiagram
  const firstTarget = entryNodes[0] ?? uiNodes[0] ?? apiNodes[0] ?? pluginNodes[0] ?? coreNodes[0] ?? skillNodes[0];
  if (firstTarget) {
    const devNode: DiagramNode = {
      id: 'actor:developer',
      label: 'Developer',
      tagline: 'The person using this project',
      description: 'The developer or end user who interacts with this project.',
      kind: 'entry',
      shape: 'circle',
      paths: [],
    };
    nodes.unshift(devNode);
    ids.add(devNode.id);
    edges.unshift({
      source: devNode.id,
      target: firstTarget.id,
      label: 'interacts with',
      relation: 'calls',
      style: 'solid',
    });
    usedEdges.add(`${devNode.id}|${firstTarget.id}`);
  }

  const connectIfMissing = (src: DiagramNode | undefined, dst: DiagramNode | undefined, label: string, dashed = false) => {
    if (!src || !dst || src.id === dst.id) return;
    const key = `${src.id}|${dst.id}`;
    if (usedEdges.has(key)) return;
    usedEdges.add(key);
    edges.push({ source: src.id, target: dst.id, label, relation: 'calls', style: dashed ? 'dashed' : 'solid' });
  };

  const primaryHub = entryNodes[0] ?? apiNodes[0] ?? coreNodes[0] ?? uiNodes[0];
  for (const entry of entryNodes) {
    for (const plugin of pluginNodes) connectIfMissing(entry, plugin, 'loads extension');
    for (const skill of skillNodes) connectIfMissing(entry, skill, 'uses workflow');
    if (!pluginNodes.length && !skillNodes.length && coreNodes[0]) {
      connectIfMissing(entry, coreNodes[0], 'starts');
    }
  }
  for (const ui of uiNodes) connectIfMissing(ui, apiNodes[0] ?? coreNodes[0] ?? entryNodes[0], 'sends requests to');
  for (const api of apiNodes) connectIfMissing(api, coreNodes[0] ?? dataNodes[0], 'delegates to');
  for (const plugin of pluginNodes) {
    if (!edges.some((e) => e.source === plugin.id)) {
      connectIfMissing(plugin, skillNodes[0] ?? coreNodes[0], 'integrates with');
    }
  }
  for (const core of coreNodes) {
    if (dataNodes[0] && !edges.some((e) => e.source === core.id)) {
      connectIfMissing(core, dataNodes[0], 'reads & writes');
    }
  }
  for (const cfg of cfgNodes) {
    if (primaryHub && !edges.some((e) => e.source === cfg.id)) {
      connectIfMissing(cfg, primaryHub, 'configures', true);
    }
  }
  for (const script of scriptNodes) {
    if (primaryHub && !edges.some((e) => e.source === script.id)) {
      connectIfMissing(script, primaryHub, 'runs tooling', true);
    }
  }
  for (const testNode of testNodes) {
    const testTarget = coreNodes[0] ?? skillNodes[0] ?? primaryHub;
    if (testTarget && !edges.some((e) => e.source === testNode.id)) {
      connectIfMissing(testNode, testTarget, 'verifies', true);
    }
  }
  const extTarget = coreNodes[0] ?? apiNodes[0] ?? entryNodes[0] ?? pluginNodes[0];
  if (ids.has('ext:packages') && extTarget) {
    connectIfMissing(extTarget, nodes.find((n) => n.id === 'ext:packages'), 'depends on', true);
  }

  const finalEdges = edges.slice(0, MAX_EDGES);
  return {
    repository,
    summary: overview.summary,
    overview: staticOverview(overview, repository, readme, fileCount, symbolCount),
    walkthrough: buildStaticWalkthrough(nodes, finalEdges),
    source: 'static',
    nodes,
    edges: finalEdges,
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
  'fill:#fce7f3,stroke:#ec4899,stroke-width:1.5px,color:#831843',
  'fill:#ccfbf1,stroke:#14b8a6,stroke-width:1.5px,color:#134e4a',
  'fill:#fff7ed,stroke:#f97316,stroke-width:1.5px,color:#7c2d12',
];

function nodeDefinition(safeId: string, node: DiagramNode): string {
  const rawTitle = mermaidText(node.label, 48) || 'block';
  const fileName = node.paths[0]?.split('/').pop();
  const isActorOrExternal = node.shape === 'circle' || node.shape === 'hexagon';
  const escapedFile = fileName ? fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  const title = escapedFile
    ? rawTitle.replace(new RegExp(`\\s*\\[${escapedFile}\\]$`, 'i'), '').trim() || rawTitle
    : rawTitle;
  // GitDiagram signature: always show [filename] under the label
  const display = !isActorOrExternal && fileName
    ? `${title}<br/>[${mermaidText(fileName, 32)}]`
    : title;

  switch (node.shape) {
    case 'circle':
      return `${safeId}(("${title}"))`;
    case 'cylinder':
      return `${safeId}[("${display}")]`;
    case 'hexagon':
      return `${safeId}{{"${title}"}}`;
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

  const GROUP_ORDER = [
    'Entry Points', 'Client & Interface', 'API & Routing', 'Plugins & Extensions',
    'Skills & Workflows', 'Core Services', 'Application Logic', 'Scripts & Tooling',
    'Build & Config', 'Data & Storage', 'Testing', 'Docs & Examples',
  ];
  const sortedGroups = [...groups.entries()].sort(([a], [b]) => {
    const ai = GROUP_ORDER.indexOf(a);
    const bi = GROUP_ORDER.indexOf(b);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });

  let groupIdx = 0;
  for (const [groupName, items] of sortedGroups) {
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

  let ungroupedIdx = 0;
  for (const { node, safeId } of ungrouped) {
    lines.push(`  ${nodeDefinition(safeId, node)}`);
    if (node.shape === 'circle') {
      lines.push(`  class ${safeId} actor`);
    } else if (node.shape === 'hexagon') {
      lines.push(`  class ${safeId} external`);
    } else {
      lines.push(`  class ${safeId} tone${(groupIdx + ungroupedIdx) % PALETTE.length}`);
      ungroupedIdx += 1;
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
  readme = '',
): Promise<RepoDiagram> {
  const evidence = buildEvidence(graph, allTreePaths, readme);
  const raw = await callGemini(evidence, repository);
  const body = (raw && validate(raw, evidence, repository)) || staticDiagram(graph, repository, readme);
  return { ...body, mermaid: compileMermaid(body) };
}

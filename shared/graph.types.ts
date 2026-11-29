/**
 * RepoVision shared graph schema.
 * This file is the single source of truth for the client and the server.
 * Import it with `import type` so no runtime code is emitted.
 */

export type NodeType =
  | 'repository'
  | 'folder'
  | 'module'
  | 'file'
  | 'function'
  | 'class'
  | 'method'
  | 'database_model'
  | 'api_route'
  | 'external_dependency';

export type EdgeType =
  | 'contains'
  | 'imports'
  | 'exports'
  | 'calls'
  | 'defines_route'
  | 'uses_model'
  | 'depends_on';

export type Confidence = 'detected' | 'inferred';

export type ArchitectureCategory =
  | 'frontend'
  | 'backend'
  | 'api'
  | 'database'
  | 'authentication'
  | 'middleware'
  | 'services'
  | 'configuration'
  | 'tests'
  | 'other';

export interface SourceRange {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export type EvidenceKind =
  | 'import_statement'
  | 'declaration'
  | 'export_statement'
  | 'call_expression'
  | 'path_pattern'
  | 'configuration'
  | 'filename_pattern';

export interface Evidence {
  kind: EvidenceKind;
  /** Repository-relative file the evidence was found in. */
  file?: string;
  range?: SourceRange;
  /** Short human-readable snippet, never the whole file. */
  detail?: string;
}

export interface GraphNode {
  /** Stable, predictable ID, e.g. `file:src/services/userService.ts`. */
  id: string;
  type: NodeType;
  name: string;
  /** Repository-relative path for file/folder nodes. */
  path?: string;
  /** Declaring file for symbol nodes. */
  file?: string;
  language?: string;
  location?: SourceRange;
  /** Direct parent in the hierarchy, when one exists. */
  parentId?: string;
  /** Evidence-based classification. Never fabricated. */
  category?: ArchitectureCategory;
  confidence: Confidence;
  evidence?: Evidence[];
  /** Symbol metadata, package versions, etc. */
  meta?: Record<string, string | number | boolean>;
}

export interface GraphEdge {
  /** Stable ID derived from source/target/relation. */
  id: string;
  source: string;
  target: string;
  relation: EdgeType;
  confidence: Confidence;
  evidence?: Evidence[];
}

export interface RepositoryRef {
  owner: string;
  name: string;
  branch: string;
  url: string;
  isPrivate: boolean;
}

export interface AnalysisGraph {
  repository: RepositoryRef;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface AnalysisStats {
  files: number;
  symbols: number;
  dependencies: number;
  externalDependencies: number;
  architectureModules: number;
}

export interface AnalysisSummary {
  id: string;
  repository: RepositoryRef;
  status: 'complete' | 'failed';
  createdAt: string;
  stats: AnalysisStats;
  /** Non-fatal problems, e.g. truncated tree or skipped large files. */
  warnings: string[];
}

export interface FileRecord {
  path: string;
  language: string;
  size: number;
  symbolCount: number;
  importCount: number;
  category?: ArchitectureCategory;
}

export interface SymbolRecord {
  id: string;
  name: string;
  kind: 'function' | 'class' | 'method' | 'database_model' | 'api_route';
  file: string;
  location: SourceRange;
  exported: boolean;
  parentName?: string;
}

export interface SourceFile {
  path: string;
  content: string;
  language: string;
  /** 1-based start/end line of the selected symbol, when requested. */
  selection?: SourceRange;
  symbols: SymbolRecord[];
}

export interface ImpactedNode {
  nodeId: string;
  name: string;
  path?: string;
  type: NodeType;
  category?: ArchitectureCategory;
  depth: number;
  relation: EdgeType;
}

export interface ImpactPath {
  from: string;
  to: string;
  nodes: string[];
}

export interface ImpactResult {
  root: string;
  direct: ImpactedNode[];
  indirect: ImpactedNode[];
  affectedCategories: ArchitectureCategory[];
  paths: ImpactPath[];
  /** Always true: results describe potential impact, not guaranteed breakage. */
  potentialOnly: true;
}

/** A newcomer-friendly grouping of the graph into a few architecture components. */
export interface OverviewComponent {
  /** `cat:database` or `dir:lib` — derived, never invented. */
  id: string;
  name: string;
  category?: ArchitectureCategory;
  confidence: Confidence;
  fileCount: number;
  symbolCount: number;
  /** Up to five representative repository-relative paths. */
  files: string[];
  inbound: number;
  outbound: number;
}

export interface OverviewRelationship {
  source: string;
  target: string;
  count: number;
  relation: EdgeType;
  sampleFiles: string[];
}

export interface ArchitectureOverview {
  repository: RepositoryRef;
  /** Templated from real counts and evidence; no generated claims. */
  summary: string;
  components: OverviewComponent[];
  relationships: OverviewRelationship[];
  externalDependencies: Array<{ name: string; usedBy: number }>;
}

/** One inferred route → controller/service → model chain, built from graph evidence. */
export interface ApiFlowStep {
  nodeId: string;
  label: string;
  kind: 'route' | 'middleware' | 'controller' | 'service' | 'model';
  file?: string;
  line?: number;
  confidence: Confidence;
  evidence?: Evidence[];
}

export interface ApiFlow {
  id: string;
  routeNodeId: string;
  label: string;
  file: string;
  steps: ApiFlowStep[];
  /** Step order is inferred from static imports, never observed at runtime. */
  confidence: Confidence;
}

/** A box in the repository flowchart. Every path in it is a real analyzed file. */
export interface DiagramNode {
  id: string;
  label: string;
  /** Short 4-9 word plain-language role shown inside the flowchart box. */
  tagline?: string;
  /** Plain-language note written by Gemini, or derived from static evidence. */
  description: string;
  kind: 'entry' | 'ui' | 'service' | 'data' | 'config' | 'test' | 'group';
  /** Optional subgraph/domain title (e.g. "Document knowledge", "Chat experience"). */
  group?: string;
  /** Optional Mermaid node shape for richer architectural diagrams. */
  shape?: 'box' | 'rounded' | 'cylinder' | 'hexagon' | 'circle' | 'stadium';
  /** Exact repository-relative paths represented by this box. */
  paths: string[];
}

/** An arrow between two flowchart boxes, backed by a real graph edge. */
export interface DiagramEdge {
  source: string;
  target: string;
  label: string;
  relation: EdgeType;
  style?: 'solid' | 'dashed';
}

/** One plain-language step in a flowchart-style walkthrough of the repository. */
export interface DiagramStep {
  id: string;
  title: string;
  /** Plain, everyday developer language explaining what happens in this step and why. */
  explanation: string;
  /** Diagram node IDs involved in this step. */
  nodeIds: string[];
  /** Short connecting verb phrase leading into the next step. */
  nextLabel?: string;
}

/** GitDiagram-style view: one generated flowchart plus its plain-language overview. */
export interface RepoDiagram {
  repository: RepositoryRef;
  /** Short architecture summary (2–4 sentences). */
  summary: string;
  /**
   * Detailed, plain-language explanation of what the project is and what its
   * author built, written for a developer who has never seen the repository.
   * Optional for backward compatibility with analyses stored before this field.
   */
  overview?: string;
  /** Ordered, plain-language walkthrough steps that explain the repo end-to-end. */
  walkthrough?: DiagramStep[];
  /** `gemini` when the AI response passed validation, otherwise `static`. */
  source: 'gemini' | 'static';
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** Deterministic Mermaid source for export; node clicks link to real GitHub files. */
  mermaid: string;
}

/** POST /api/repositories/analyze and /api/repositories/private/analyze */
export interface AnalyzeRequest {
  repositoryUrl: string;
  branch?: string;
}

export interface AnalyzeResponse {
  id: string;
  summary: AnalysisSummary;
  graph: AnalysisGraph;
  diagram: RepoDiagram;
}

/* ---------- PR / Commit Diff Blast-Radius ---------- */
export interface DiffChangedFile {
  path: string;
  status: 'added' | 'modified' | 'removed' | 'renamed';
  additions: number;
  deletions: number;
  author?: string;
}

export interface ContributorSummary {
  login: string;
  avatarUrl?: string;
  commits: number;
  additions: number;
  deletions: number;
  files: string[];
  role?: string;
}

export interface DiffBlastRadiusResult {
  refType: 'pr' | 'commit';
  refLabel: string;
  title: string;
  url: string;
  changedFiles: DiffChangedFile[];
  modifiedNodeIds: string[];
  impactedNodeIds: string[];
  impactedPaths: string[];
  contributors: ContributorSummary[];
}

/* ---------- Evidence-Grounded Ask the Codebase ---------- */
export interface AskCodebaseCitation {
  path: string;
  nodeId?: string;
  reason?: string;
}

export interface AskCodebaseResponse {
  question: string;
  answer: string;
  source: 'gemini' | 'static';
  citations: AskCodebaseCitation[];
  highlightedNodeIds: string[];
}

/* ---------- API error envelope ---------- */
export interface ApiError {
  error: string;
  message: string;
  details?: string[];
}

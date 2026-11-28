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

/** POST /api/repositories/analyze and /api/repositories/private/analyze */
export interface AnalyzeRequest {
  repositoryUrl: string;
  branch?: string;
}

export interface AnalyzeResponse {
  id: string;
  summary: AnalysisSummary;
  graph: AnalysisGraph;
}

/* ---------- API error envelope ---------- */
export interface ApiError {
  error: string;
  message: string;
  details?: string[];
}

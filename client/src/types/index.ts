export type {
  NodeType,
  EdgeType,
  Confidence,
  ArchitectureCategory,
  SourceRange,
  EvidenceKind,
  Evidence,
  GraphNode,
  GraphEdge,
  RepositoryRef,
  AnalysisGraph,
  AnalysisStats,
  AnalysisSummary,
  FileRecord,
  SymbolRecord,
  SourceFile,
  ImpactedNode,
  ImpactPath,
  ImpactResult,
  ArchitectureOverview,
  OverviewComponent,
  OverviewRelationship,
  DiagramNode,
  DiagramEdge,
  DiagramStep,
  RepoDiagram,
  ApiFlow,
  ApiFlowStep,
  AnalyzeRequest,
  AnalyzeResponse,
  DiffChangedFile,
  ContributorSummary,
  DiffBlastRadiusResult,
  AskCodebaseCitation,
  AskCodebaseResponse,
  ApiError,
} from '../../../shared/graph.types';

import type { Node } from '@xyflow/react';
import type { ArchitectureCategory, Confidence, NodeType } from '../../../shared/graph.types';

export type Selection = {
  kind: 'node' | 'file' | 'symbol';
  id: string;
  nodeId?: string;
  file?: string;
} | null;

/** Data attached to every React Flow node rendered by GraphNode. */
export interface GraphNodeData extends Record<string, unknown> {
  label: string;
  sublabel: string;
  kind: NodeType;
  category?: ArchitectureCategory;
  confidence: Confidence;
  selected: boolean;
  isImpact: boolean;
  isMatch: boolean;
  collapsed: boolean;
  hasChildren: boolean;
  onToggle: (id: string) => void;
}

export type RepoFlowNode = Node<GraphNodeData, 'repovision'>;

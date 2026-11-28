import type { AnalysisGraph, ApiFlow, ApiFlowStep, GraphEdge, GraphNode } from '../../../shared/graph.types';

const SERVICE_HINT = /(^|\/)(services?|controllers?|middlewares?|guards?|handlers?|auth)(\/|$)/i;
const MODEL_HINT = /(^|\/)(models?|db|database|schemas?|repositories?)(\/|$)/i;

function stepFor(
  node: GraphNode,
  kind: ApiFlowStep['kind'],
  confidence: ApiFlowStep['confidence'],
  evidence?: GraphEdge['evidence'],
): ApiFlowStep {
  return {
    nodeId: node.id,
    label: node.name,
    kind,
    file: node.path ?? node.file,
    line: node.location?.startLine,
    confidence,
    evidence,
  };
}

function serviceKind(path: string): ApiFlowStep['kind'] {
  if (/(^|\/)middlewares?(\/|$)/i.test(path) || /(^|\/)guards?(\/|$)/i.test(path)) return 'middleware';
  if (/(^|\/)controllers?(\/|$)/i.test(path)) return 'controller';
  return 'service';
}

function isModel(node: GraphNode): boolean {
  return node.type === 'database_model' || (node.type === 'file' && MODEL_HINT.test(node.path ?? ''));
}

/**
 * Build route → service/controller → model chains from import edges only.
 * Ordering is inferred; these edges do not prove runtime execution order.
 */
export function analyzeFlows(graph: AnalysisGraph): ApiFlow[] {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const imports = graph.edges.filter((edge) => edge.relation === 'imports');
  const usesModel = graph.edges.filter((edge) => edge.relation === 'uses_model');
  const dependenciesFrom = (source: string): GraphEdge[] => [
    ...imports.filter((edge) => edge.source === source),
    ...usesModel.filter((edge) => edge.source === source),
  ];
  const flows: ApiFlow[] = [];

  for (const route of graph.nodes.filter((node) => node.type === 'api_route' && node.file)) {
    const routeFileId = `file:${route.file}`;
    const routeEvidence = route.location
      ? [{ kind: 'declaration' as const, file: route.file, range: route.location }]
      : undefined;
    const routeStep = stepFor(route, 'route', 'detected', routeEvidence);
    const seen = new Set<string>([route.id]);
    const seenFiles = new Set<string>([route.file!]);

    // First pass: services/controllers/middleware imported by the route's file.
    const serviceSteps: ApiFlowStep[] = [];
    const modelSources = [routeFileId];
    for (const edge of imports.filter((candidate) => candidate.source === routeFileId)) {
      const target = nodes.get(edge.target);
      if (!target || target.type !== 'file' || !SERVICE_HINT.test(target.path ?? '')) continue;
      if (seen.has(target.id)) continue;
      seen.add(target.id);
      seenFiles.add(target.path ?? target.file ?? target.id);
      serviceSteps.push(stepFor(target, serviceKind(target.path ?? ''), 'inferred', edge.evidence));
      modelSources.push(target.id);
    }

    // Second pass: models imported by the route file or by any discovered service.
    const modelSteps: ApiFlowStep[] = [];
    for (const source of modelSources) {
      for (const edge of dependenciesFrom(source)) {
        const target = nodes.get(edge.target);
        if (!target || !isModel(target) || seen.has(target.id)) continue;
        const fileKey = target.path ?? target.file ?? target.id;
        if (seenFiles.has(fileKey)) continue;
        seenFiles.add(fileKey);
        seen.add(target.id);
        modelSteps.push(stepFor(target, 'model', 'inferred', edge.evidence));
      }
    }

    const steps = [routeStep, ...serviceSteps, ...modelSteps];
    if (steps.length < 2) continue;
    flows.push({
      id: `flow:${route.id}`,
      routeNodeId: route.id,
      label: route.name,
      file: route.file!,
      steps,
      confidence: 'inferred',
    });
  }

  return flows;
}

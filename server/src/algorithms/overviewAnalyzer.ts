import type {
  AnalysisGraph,
  ArchitectureCategory,
  ArchitectureOverview,
  OverviewComponent,
  OverviewRelationship,
} from '../../../shared/graph.types';

const categoryLabels: Record<ArchitectureCategory, string> = {
  frontend: 'Frontend',
  backend: 'Backend',
  api: 'API',
  database: 'Database',
  authentication: 'Authentication',
  middleware: 'Middleware',
  services: 'Services',
  configuration: 'Configuration',
  tests: 'Tests',
  other: 'Other',
};

function humanizeDirectory(value: string): string {
  return value.replace(/^_+/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase()).trim();
}

/** Group files by evidence-based category, falling back to their real directory. */
function componentFor(path: string, category: ArchitectureCategory | undefined): { id: string; name: string } {
  if (category && category !== 'other') {
    return { id: `cat:${category}`, name: categoryLabels[category] };
  }
  const parts = path.split('/').filter(Boolean);
  if (parts.length <= 1) return { id: 'dir:root', name: 'Repository root' };
  const id = `dir:${parts.slice(0, -1).join('/')}`;
  if (parts[0] === 'src' && parts.length === 2) return { id, name: 'Application' };
  return { id, name: humanizeDirectory(parts[parts.length - 2]!) };
}

/** Build a small, explained architecture map from real graph nodes and edges. */
export function analyzeOverview(graph: AnalysisGraph): ArchitectureOverview {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const files = graph.nodes.filter((node) => node.type === 'file' && node.path);
  const symbols = graph.nodes.filter((node) => ['function', 'class', 'method', 'database_model', 'api_route'].includes(node.type));
  const componentOfFile = new Map<string, string>();
  const components = new Map<string, OverviewComponent>();

  for (const file of files) {
    const path = file.path!;
    const info = componentFor(path, file.category);
    componentOfFile.set(path, info.id);
    const existing = components.get(info.id) ?? {
      id: info.id,
      name: info.name,
      category: file.category && file.category !== 'other' ? file.category : undefined,
      confidence: 'inferred' as const,
      fileCount: 0,
      symbolCount: 0,
      files: [],
      inbound: 0,
      outbound: 0,
    };
    existing.fileCount += 1;
    if (existing.files.length < 5) existing.files.push(path);
    components.set(info.id, existing);
  }
  for (const symbol of symbols) {
    const componentId = componentOfFile.get(symbol.file ?? '');
    if (componentId) components.get(componentId)!.symbolCount += 1;
  }

  const relationships = new Map<string, OverviewRelationship>();
  const externals = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.relation === 'depends_on') {
      const target = nodesById.get(edge.target);
      const sourceNode = nodesById.get(edge.source);
      const sourcePath = sourceNode?.path ?? sourceNode?.file;
      if (target?.type !== 'external_dependency' || !sourcePath) continue;
      const users = externals.get(target.name) ?? new Set<string>();
      users.add(sourcePath);
      externals.set(target.name, users);
      continue;
    }
    if (edge.relation !== 'imports' && edge.relation !== 'uses_model') continue;
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);
    const sourcePath = sourceNode?.path ?? sourceNode?.file;
    const targetPath = targetNode?.path ?? targetNode?.file;
    const source = sourcePath ? componentOfFile.get(sourcePath) : undefined;
    const target = targetPath ? componentOfFile.get(targetPath) : undefined;
    if (!source || !target || source === target) continue;
    const key = `${edge.relation}:${source}→${target}`;
    const existing = relationships.get(key) ?? {
      source,
      target,
      relation: edge.relation,
      count: 0,
      sampleFiles: [],
    };
    existing.count += 1;
    if (sourcePath && existing.sampleFiles.length < 3 && !existing.sampleFiles.includes(sourcePath)) {
      existing.sampleFiles.push(sourcePath);
    }
    relationships.set(key, existing);
  }

  const relationshipCount = relationships.size;

  const sortedComponents = [...components.values()].sort(
    (a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name),
  );
  const sortedRelationships = [...relationships.values()]
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source))
    .slice(0, 40);
  // Counts match the arrows actually drawn in the diagram.
  for (const relationship of sortedRelationships) {
    components.get(relationship.source)!.outbound += relationship.count;
    components.get(relationship.target)!.inbound += relationship.count;
  }
  const externalDependencies = [...externals.entries()]
    .map(([name, users]) => ({ name, usedBy: users.size }))
    .sort((a, b) => b.usedBy - a.usedBy || a.name.localeCompare(b.name));
  const apiRoutes = graph.nodes.filter((node) => node.type === 'api_route').length;
  const top = sortedComponents[0];
  const { owner, name, branch } = graph.repository;

  const summary = [
    `${owner}/${name}@${branch} has ${files.length} analyzed source files and ${symbols.length} symbols.`,
    sortedComponents.length
      ? `${sortedComponents.length} components were identified from directory and path evidence; the largest is ${top!.name} (${top!.fileCount} files).`
      : 'No source files were available for analysis.',
    relationshipCount
      ? `${relationshipCount} cross-component import relationships connect these components.`
      : 'No cross-component imports were found in the analyzed files.',
    apiRoutes ? `${apiRoutes} API route declarations were found.` : '',
    externalDependencies.length
      ? `${externalDependencies.length} external packages are referenced by the analyzed files.`
      : 'No external packages were referenced.',
    'Components and relationships are inferred from static evidence, not observed runtime behavior.',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    repository: graph.repository,
    summary,
    components: sortedComponents,
    relationships: sortedRelationships,
    externalDependencies,
  };
}

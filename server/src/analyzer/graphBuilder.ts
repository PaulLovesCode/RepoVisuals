import type {
  AnalysisGraph,
  ArchitectureCategory,
  Evidence,
  FileRecord,
  GraphEdge,
  GraphNode,
  RepositoryRef,
  SourceRange,
  SymbolRecord,
} from '../../../shared/graph.types';
import type { InternalFile } from '../types/app.types';
import { languageForPath } from '../utils/validation';
import type { DeclarationKind, ParsedFile } from './astParser';
import { symbolId } from './astParser';
import { resolveImport } from './dependencyResolver';
import type { ResolvedDependency } from './dependencyResolver';

export interface GraphBuildResult {
  graph: AnalysisGraph;
  symbols: SymbolRecord[];
  files: FileRecord[];
  warnings: string[];
}

const MODULE_ROOTS = new Set(['src', 'server', 'app', 'lib']);

/** Evidence-based category from a path. "other" means no path evidence was found. */
function categoryForPath(path: string): ArchitectureCategory {
  const value = path.toLowerCase();
  if (/(^|\/)(tests?|specs?|__tests__)(\/|$)/.test(value) || /\.(test|spec)\.[a-z]+$/.test(value)) {
    return 'tests';
  }
  if (/(^|\/)(auth|authentication|login|session|jwt)(\/|$)/.test(value)) return 'authentication';
  if (/(^|\/)(middlewares?|guards|interceptors)(\/|$)/.test(value)) return 'middleware';
  if (/(^|\/)(models?|db|database|prisma|migrations?|schemas?)(\/|$)/.test(value)) return 'database';
  if (/(^|\/)(api|apis|routes?|controllers?|endpoints?|handlers?)(\/|$)/.test(value)) return 'api';
  if (/(^|\/)(config|configuration|settings)(\/|$)/.test(value) || /(config|settings)\.[a-z]+$/.test(value)) {
    return 'configuration';
  }
  if (/(^|\/)(server|backend)(\/|$)/.test(value)) return 'backend';
  if (/(^|\/)(components?|pages?|ui|views?|frontend|client)(\/|$)/.test(value)) return 'frontend';
  if (/(^|\/)(services?|utils?|lib)(\/|$)/.test(value)) return 'services';
  return 'other';
}

function baseName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] ?? path;
}

function parentDirectory(path: string): string | undefined {
  const index = path.lastIndexOf('/');
  return index === -1 ? undefined : path.slice(0, index);
}

/** One module per second-level directory under src/server/app/lib. */
function moduleForPath(path: string): string | undefined {
  const parts = path.split('/');
  if (parts.length < 2) return undefined;
  const root = parts[0]!;
  if (MODULE_ROOTS.has(root)) {
    return parts.length >= 3 ? `${root}/${parts[1]}` : undefined;
  }
  return root;
}

function isOrmModel(
  declaration: { kind: DeclarationKind; baseName?: string },
  path: string,
): boolean {
  if (declaration.kind !== 'class') return false;
  if (/(^|\/)(models?|db|database|prisma|schemas?)(\/|$)/i.test(path)) return true;
  return Boolean(declaration.baseName && /(^|\.)model$/i.test(declaration.baseName));
}

export function buildGraph(
  repository: RepositoryRef,
  files: InternalFile[],
  parsed: ParsedFile[],
): GraphBuildResult {
  const warnings: string[] = [];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const edgeIds = new Set<string>();
  const nodeIds = new Set<string>();

  const parsedByPath = new Map(parsed.map((item) => [item.path, item]));
  const allPaths = new Set([...files.map((file) => file.path), ...parsed.map((item) => item.path)]);
  const repoId = `repo:${repository.owner}/${repository.name}`;

  const addNode = (node: GraphNode): void => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  };

  const addEdge = (
    source: string,
    target: string,
    relation: GraphEdge['relation'],
    confidence: GraphEdge['confidence'],
    evidence?: Evidence[],
  ): void => {
    const id = `${relation}:${source}→${target}`;
    if (edgeIds.has(id) || source === target) return;
    edgeIds.add(id);
    edges.push({ id, source, target, relation, confidence, evidence });
  };

  // Repository root.
  addNode({
    id: repoId,
    type: 'repository',
    name: `${repository.owner}/${repository.name}`,
    confidence: 'detected',
    evidence: [{ kind: 'path_pattern', detail: repository.url }],
  });

  // Folder nodes for every ancestor directory.
  const folderPaths = new Set<string>();
  for (const file of files) {
    const parts = file.path.split('/');
    for (let index = 1; index < parts.length; index += 1) {
      folderPaths.add(parts.slice(0, index).join('/'));
    }
  }
  const sortedFolders = [...folderPaths].sort(
    (a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b),
  );
  for (const folder of sortedFolders) {
    const category = categoryForPath(folder);
    const parent = parentDirectory(folder);
    addNode({
      id: `folder:${folder}`,
      type: 'folder',
      name: baseName(folder),
      path: folder,
      parentId: parent ? `folder:${parent}` : repoId,
      category,
      confidence: 'detected',
      evidence: [{ kind: 'path_pattern', detail: `category: ${category} (inferred from path)` }],
    });
  }

  // Module nodes for meaningful second-level directories.
  const modulePaths = new Set<string>();
  for (const file of files) {
    const module = moduleForPath(file.path);
    if (module) modulePaths.add(module);
  }
  for (const module of [...modulePaths].sort()) {
    const category = categoryForPath(module);
    const parent = parentDirectory(module);
    addNode({
      id: `module:${module}`,
      type: 'module',
      name: baseName(module),
      path: module,
      parentId: parent ? `folder:${parent}` : repoId,
      category,
      confidence: 'inferred',
      evidence: [{ kind: 'path_pattern', detail: `category: ${category} (inferred from path)` }],
    });
  }

  // File nodes.
  for (const file of files) {
    const module = moduleForPath(file.path);
    const parent = parentDirectory(file.path);
    const parentId =
      module && modulePaths.has(module)
        ? `module:${module}`
        : parent && folderPaths.has(parent)
          ? `folder:${parent}`
          : repoId;
    addNode({
      id: `file:${file.path}`,
      type: 'file',
      name: baseName(file.path),
      path: file.path,
      language: file.language ?? languageForPath(file.path),
      parentId,
      category: categoryForPath(file.path),
      confidence: 'detected',
      evidence: [{ kind: 'filename_pattern', file: file.path }],
    });
  }

  // Symbol nodes and FileRecord/SymbolRecord data.
  const symbols: SymbolRecord[] = [];
  const fileRecords: FileRecord[] = [];
  for (const file of files) {
    const item = parsedByPath.get(file.path);
    fileRecords.push({
      path: file.path,
      language: file.language,
      size: Buffer.byteLength(file.content, 'utf8'),
      symbolCount: item?.declarations.length ?? 0,
      importCount: item?.imports.length ?? 0,
      category: categoryForPath(file.path),
    });
  }

  for (const item of parsed) {
    for (const declaration of item.declarations) {
      const kind: DeclarationKind = isOrmModel(declaration, item.path)
        ? 'database_model'
        : declaration.kind;
      const id = symbolId(item.path, kind, declaration.name, declaration.parentName);
      const location: SourceRange = {
        startLine: declaration.line,
        startColumn: declaration.column,
        endLine: declaration.endLine,
        endColumn: declaration.endColumn,
      };
      symbols.push({
        id,
        name: declaration.name,
        kind,
        file: item.path,
        location,
        exported: declaration.exported,
        parentName: declaration.parentName,
      });
      addNode({
        id,
        type: kind,
        name: declaration.name,
        file: item.path,
        location,
        parentId: `file:${item.path}`,
        category: categoryForPath(item.path),
        // Model roles are inferred from path/declaration evidence, never asserted.
        confidence: kind === 'database_model' ? 'inferred' : 'detected',
        evidence: [{ kind: 'declaration', file: item.path, range: location }],
      });
    }
  }

  // Hierarchy edges from each node's direct parent.
  for (const node of nodes) {
    if (node.parentId) addEdge(node.parentId, node.id, 'contains', 'detected');
  }

  // Exports.
  for (const symbol of symbols) {
    if (!symbol.exported) continue;
    addEdge(`file:${symbol.file}`, symbol.id, 'exports', 'detected', [
      { kind: 'export_statement', file: symbol.file, range: symbol.location },
    ]);
  }

  // Imports and external dependencies.
  let unresolvedImports = 0;
  const databaseEvidence: Evidence[] = [];
  const resolutions = new Map<string, ResolvedDependency>();
  for (const item of parsed) {
    for (const imported of item.imports) {
      const key = `${item.path}::${imported.moduleSpecifier}`;
      let resolution = resolutions.get(key);
      if (!resolution) {
        resolution = resolveImport(item.path, imported.moduleSpecifier, allPaths);
        resolutions.set(key, resolution);
      }
      const evidence: Evidence[] = [
        {
          kind: 'import_statement',
          file: item.path,
          range: imported.range,
          detail: imported.moduleSpecifier,
        },
      ];
      if (/(prisma|mongoose|sequelize|knex|drizzle|typeorm|mysql|postgres|sqlite|mongodb|supabase)/i.test(imported.moduleSpecifier)) {
        databaseEvidence.push(evidence[0]!);
      }
      if (resolution.kind === 'local') {
        addEdge(`file:${item.path}`, `file:${resolution.path}`, 'imports', 'detected', evidence);
      } else if (resolution.kind === 'external') {
        addNode({
          id: `external:${resolution.name}`,
          type: 'external_dependency',
          name: resolution.name,
          confidence: 'detected',
          evidence,
        });
        addEdge(`file:${item.path}`, `external:${resolution.name}`, 'depends_on', 'detected', evidence);
      } else {
        unresolvedImports += 1;
      }
    }
  }
  if (unresolvedImports > 0) {
    warnings.push(`Skipped ${unresolvedImports} import(s) that could not be resolved within the analyzed files.`);
  }

  // Database evidence: a Database block exists only when the repository shows a library import or an ORM model.
  const modelSymbols = symbols.filter((symbol) => symbol.kind === 'database_model');
  if (modelSymbols.length > 0 || databaseEvidence.length > 0) {
    addNode({
      id: 'module:database',
      type: 'module',
      name: 'Database',
      category: 'database',
      confidence: 'inferred',
      evidence: databaseEvidence.slice(0, 5).length > 0
        ? databaseEvidence.slice(0, 5)
        : [{ kind: 'path_pattern', detail: 'ORM model declarations' }],
    });
    for (const model of modelSymbols) {
      addEdge('module:database', model.id, 'contains', 'inferred', [
        { kind: 'declaration', file: model.file, range: model.location },
      ]);
    }
  }
  for (const item of parsed) {
    for (const imported of item.imports) {
      const resolution = resolutions.get(`${item.path}::${imported.moduleSpecifier}`);
      if (resolution?.kind !== 'local') continue;
      for (const model of modelSymbols.filter((candidate) => candidate.file === resolution.path)) {
        addEdge(`file:${item.path}`, model.id, 'uses_model', 'detected', [
          { kind: 'import_statement', file: item.path, range: imported.range, detail: imported.moduleSpecifier },
        ]);
      }
    }
  }

  // Calls: only connect symbols we can name confidently.
  const symbolsByFile = new Map<string, Map<string, string>>();
  for (const symbol of symbols) {
    let byName = symbolsByFile.get(symbol.file);
    if (!byName) {
      byName = new Map<string, string>();
      symbolsByFile.set(symbol.file, byName);
    }
    if (!byName.has(symbol.name)) byName.set(symbol.name, symbol.id);
  }

  for (const item of parsed) {
    const bindings = new Map<string, { kind: 'local'; id: string } | { kind: 'import'; path: string }>();
    for (const [name, id] of symbolsByFile.get(item.path) ?? []) {
      bindings.set(name, { kind: 'local', id });
    }
    for (const imported of item.imports) {
      const resolution = resolutions.get(`${item.path}::${imported.moduleSpecifier}`);
      if (resolution?.kind !== 'local') continue;
      for (const name of imported.names) {
        if (!bindings.has(name)) bindings.set(name, { kind: 'import', path: resolution.path });
      }
    }

    for (const call of item.calls) {
      const binding = bindings.get(call.name);
      if (!binding) continue;
      let targetId: string | undefined;
      let confidence: GraphEdge['confidence'] = 'detected';
      if (binding.kind === 'local') {
        targetId = binding.id;
      } else {
        const matches = symbols.filter((symbol) => symbol.file === binding.path && symbol.name === call.name);
        if (matches.length === 1) targetId = matches[0]!.id;
        else if (matches.length > 1) {
          targetId = matches[0]!.id;
          confidence = 'inferred';
        }
      }
      if (!targetId) continue;
      const sourceId = call.enclosingName ? symbolsByFile.get(item.path)?.get(call.enclosingName) : undefined;
      if (!sourceId || sourceId === targetId) continue;
      addEdge(sourceId, targetId, 'calls', confidence, [
        { kind: 'call_expression', file: item.path, range: call.range, detail: call.name },
      ]);
    }
  }

  for (const item of parsed) warnings.push(...item.warnings);

  return {
    graph: { repository, nodes, edges },
    symbols,
    files: fileRecords,
    warnings,
  };
}

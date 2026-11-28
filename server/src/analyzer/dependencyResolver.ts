const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'];

export type ResolvedDependency =
  | { kind: 'local'; path: string }
  | { kind: 'external'; name: string }
  | { kind: 'unresolved'; name: string };

function clean(value: string): string {
  return value.replace(/\\/g, '/');
}

/** Join a directory and a relative import without using OS-specific separators. */
function joinPath(directory: string, relative: string): string {
  const parts = directory ? directory.split('/').filter(Boolean) : [];
  for (const part of relative.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function directoryOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/** Check a base path with and without an extension, then as an index file. */
function findLocal(base: string, allPaths: Set<string>): string | undefined {
  const stripped = base.replace(/\.(js|py)$/, '');
  const bases = stripped === base ? [base] : [base, stripped];
  for (const candidateBase of bases) {
    if (allPaths.has(candidateBase)) return candidateBase;
    for (const extension of SOURCE_EXTENSIONS) {
      const withExtension = `${candidateBase}${extension}`;
      if (allPaths.has(withExtension)) return withExtension;
    }
    const packageInit = `${candidateBase}/__init__.py`;
    if (allPaths.has(packageInit)) return packageInit;
    for (const extension of SOURCE_EXTENSIONS) {
      const index = `${candidateBase}/index${extension}`;
      if (allPaths.has(index)) return index;
    }
  }
  return undefined;
}

// shortcut: common "@/" "~/" "src/" aliases are assumed to point at "src";
// tsconfig "paths" are not parsed, so custom aliases stay unresolved.
function aliasBase(moduleSpecifier: string): string | undefined {
  if (moduleSpecifier.startsWith('@/') || moduleSpecifier.startsWith('~/')) {
    return `src/${moduleSpecifier.slice(2)}`;
  }
  if (moduleSpecifier.startsWith('src/')) return moduleSpecifier;
  return undefined;
}

/** Resolve one import against the set of analyzed repository-relative paths. */
export function resolveImport(
  fromPath: string,
  moduleSpecifier: string,
  allPaths: Set<string>,
): ResolvedDependency {
  const spec = clean(moduleSpecifier);
  const from = clean(fromPath);

  if (spec.startsWith('./') || spec.startsWith('../')) {
    const base = joinPath(directoryOf(from), spec);
    const found = findLocal(base, allPaths);
    return found ? { kind: 'local', path: found } : { kind: 'unresolved', name: spec };
  }

  const alias = aliasBase(spec);
  if (alias) {
    const found = findLocal(alias, allPaths);
    return found ? { kind: 'local', path: found } : { kind: 'unresolved', name: spec };
  }

  if (spec.startsWith('/')) return { kind: 'unresolved', name: spec };

  const segments = spec.split('/');
  const name = spec.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]!;
  return { kind: 'external', name };
}
